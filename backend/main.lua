local logger     = require("logger")
local millennium = require("millennium")
local json       = require("json")
local utils      = require("utils")
local sgdb       = require("sgdb")
local images     = require("images")
local icons      = require("icons")

-- Functions marked ---@ffi are called from the frontend as backend.<name>(...).
-- They return JSON strings; errors come back as data ({ ok = false, error = code }).

local KINDS = { grids = true, heroes = true, logos = true, icons = true }

local function game_view(g)
    return { id = g.id, name = g.name, year = g.release_date and os.date("!%Y", g.release_date) or nil, verified = g.verified }
end

local function image_view(i)
    return {
        id = i.id,
        url = i.url,
        thumb = i.thumb,
        width = i.width,
        height = i.height,
        style = i.style,
        mime = i.mime,
        nsfw = i.nsfw,
        humor = i.humor,
        epilepsy = i.epilepsy,
        score = i.score,
        upvotes = i.upvotes,
        downvotes = i.downvotes,
        author = i.author and i.author.name or nil,
    }
end

---@ffi
---@param key string key to test; empty tests the saved one
---@return string
function sgdb_check_key(key)
    local r = sgdb.get("/search/autocomplete/portal", key, true)
    return sgdb.result({ ok = r.ok, error = r.error, status = r.status })
end

---@ffi
---@param appid number Steam appid
---@return string
function sgdb_game_for_steam(appid)
    local r = sgdb.get("/games/steam/" .. math.floor(appid))
    if not r.ok then return sgdb.result(r) end
    return sgdb.result({ ok = true, game = game_view(r.body.data or {}) })
end

---@ffi
---@param term string
---@return string
function sgdb_search(term)
    term = utils.trim(tostring(term or ""))
    if term == "" then return sgdb.result({ ok = true, games = {} }) end
    local r = sgdb.get("/search/autocomplete/" .. utils.url_encode(term))
    if not r.ok then return sgdb.result(r) end
    local games = {}
    for _, g in ipairs(r.body.data or {}) do table.insert(games, game_view(g)) end
    return sgdb.result({ ok = true, games = games })
end

---@ffi
---@param kind string grids, heroes, logos or icons
---@param game_id number SteamGridDB game id
---@param params string JSON object of query parameters (styles, dimensions, nsfw, ...)
---@param page number 0-based
---@return string
function sgdb_images(kind, game_id, params, page)
    if not KINDS[kind] then return sgdb.result({ ok = false, error = "bad_kind" }) end
    local ok, p = pcall(json.decode, params or "{}")
    if not ok or type(p) ~= "table" then p = {} end
    p.page = math.floor(page or 0)
    local r = sgdb.get("/" .. kind .. "/game/" .. math.floor(game_id) .. "?" .. sgdb.query_string(p))
    if not r.ok then return sgdb.result(r) end
    local list = {}
    for _, i in ipairs(r.body.data or {}) do table.insert(list, image_view(i)) end
    return sgdb.result({ ok = true, images = list, page = r.body.page, total = r.body.total, limit = r.body.limit })
end

---@ffi
---@param url string https URL of an image
---@return string
function image_prepare(url)
    return json.encode(images.prepare(url))
end

---@ffi
---@param id string id from image_prepare
---@param index number 0-based chunk
---@return string
function image_chunk(id, index)
    return images.chunk(id, index)
end

---@ffi
---@param id string id from image_prepare
---@return boolean
function image_release(id)
    images.release(id)
    return true
end

-- Icons (see icons.lua). account_id is the Steam user's account id, for userdata paths.

---@ffi
---@return string
function icons_get()
    return json.encode({ ok = true, icons = icons.registry() })
end

---@ffi
---@param account_id string
---@param appid number Steam game appid
---@param b64 string PNG, base64
---@return string
function icon_set_game(account_id, appid, b64)
    return json.encode(icons.set_game(tostring(account_id), appid, b64))
end

---@ffi
---@param account_id string
---@param appid number shortcut appid
---@param b64 string .ico, base64
---@return string
function icon_set_shortcut(account_id, appid, b64)
    return json.encode(icons.set_shortcut(tostring(account_id), appid, b64))
end

---@ffi
---@param account_id string
---@param appid number
---@return string
function icon_reset(account_id, appid)
    return json.encode(icons.reset(tostring(account_id), appid))
end

-- Settings live in Millennium's plugin config. The API key never goes back to the
-- frontend: it only learns whether one is saved and its last characters.

local SETTINGS = { language = "string", nsfw = "boolean", humor = "boolean" }

local function settings_view()
    local all = millennium.config.get_all() or {}
    local k = all.sgdbKey
    local has_key = type(k) == "string" and k ~= ""
    return {
        hasKey = has_key,
        keyHint = has_key and k:sub(-4) or nil,
        language = all.language or "auto",
        nsfw = all.nsfw == true,
        humor = all.humor == true,
        games = type(all.games) == "table" and all.games or {},
    }
end

---@ffi
---@return string
function settings_get()
    return json.encode(settings_view())
end

---@ffi
---@param name string setting name
---@param value string JSON-encoded value
---@return string
function settings_set(name, value)
    local ok, v = pcall(json.decode, value)
    if not ok then return json.encode({ ok = false, error = "bad_value" }) end
    if name == "sgdbKey" then
        if type(v) ~= "string" then return json.encode({ ok = false, error = "bad_value" }) end
        v = utils.trim(v)
        if v == "" then millennium.config.delete("sgdbKey") else millennium.config.set("sgdbKey", v) end
        sgdb.clear_cache()
    elseif SETTINGS[name] then
        if type(v) ~= SETTINGS[name] then return json.encode({ ok = false, error = "bad_value" }) end
        millennium.config.set(name, v)
    else
        return json.encode({ ok = false, error = "unknown_setting" })
    end
    return json.encode({ ok = true, settings = settings_view() })
end

---@ffi
---@param appid number Steam appid (shortcuts too)
---@param game string JSON { id, name } of the SteamGridDB game, or "null" to forget it
---@return string
function settings_set_game(appid, game)
    local ok, g = pcall(json.decode, game)
    if not ok then return json.encode({ ok = false, error = "bad_value" }) end
    local games = millennium.config.get("games")
    if type(games) ~= "table" then games = {} end
    local key = tostring(math.floor(appid))
    if type(g) == "table" and g.id then
        games[key] = { id = math.floor(g.id), name = tostring(g.name or "") }
    else
        games[key] = nil
    end
    millennium.config.set("games", games)
    return json.encode({ ok = true })
end

local function on_load()
    logger:info("Quick SteamGrid loaded, Millennium " .. millennium.version())
    millennium.ready()
    pcall(images.clean_cache)
end

local function on_unload()
    logger:info("Quick SteamGrid unloaded")
end

return {
    on_load = on_load,
    on_unload = on_unload,
}
