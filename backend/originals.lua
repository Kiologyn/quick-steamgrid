-- Official artwork: Steam (Store API + SteamGridDB's copy of Steam's data) and
-- GOG GamesDB (games from other stores). Every function returns URLs only; images
-- are downloaded later like any other.

local json  = require("json")
local utils = require("utils")
local web   = require("web")
local sgdb  = require("sgdb")

local M = {}

M.STEAM_CDN = "https://shared.steamstatic.com/store_item_assets/"
M.COMMUNITY = "https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/"

local function is_hash(s)
    return type(s) == "string" and #s == 40 and s:match("^%x+$") ~= nil
end

--- "steam/apps/620/${FILENAME}?t=1" + "abc/header.jpg" → full CDN URL.
function M.fill(format, file)
    if type(format) ~= "string" or type(file) ~= "string" or file == "" then return nil end
    local a, b = format:find("${FILENAME}", 1, true)
    if not a then return nil end
    return M.STEAM_CDN .. format:sub(1, a - 1) .. file .. format:sub(b + 1)
end

--- Library assets of one store item (IStoreBrowseService/GetItems, include_assets).
function M.parse_store_item(item)
    local a = type(item) == "table" and item.assets
    if type(a) ~= "table" then return nil end
    local f = a.asset_url_format
    return {
        capsule = M.fill(f, a.library_capsule_2x) or M.fill(f, a.library_capsule),
        header = M.fill(f, a.header_2x) or M.fill(f, a.header),
        hero = M.fill(f, a.library_hero_2x) or M.fill(f, a.library_hero),
        icon_hash = is_hash(a.community_icon) and a.community_icon or nil,
    }
end

--- Store assets for many appids at once (≤ 100 per request). Returns appid → assets.
function M.store_assets(appids)
    local out = {}
    local ids = {}
    for _, id in ipairs(appids) do
        local n = math.floor(tonumber(id) or 0)
        if n > 0 then table.insert(ids, { appid = n }) end
    end
    for i = 1, #ids, 100 do
        local batch = {}
        for j = i, math.min(i + 99, #ids) do table.insert(batch, ids[j]) end
        local input = json.encode({
            ids = batch,
            context = { language = "english", country_code = "US" },
            data_request = { include_assets = true },
        })
        local r = web.get_json("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=" .. utils.url_encode(input))
        if r.ok and type(r.body.response) == "table" then
            for _, item in ipairs(r.body.response.store_items or {}) do
                if item.appid and item.success == 1 then out[tostring(item.appid)] = M.parse_store_item(item) end
            end
        end
    end
    return out
end

--- SteamGridDB's "logo_position" (snake case, strings) → Steam's logo position.
function M.logo_position(raw)
    local ok, p = pcall(json.decode, raw or "")
    if not ok or type(p) ~= "table" or type(p.pinned_position) ~= "string" then return nil end
    local w, h = tonumber(p.width_pct), tonumber(p.height_pct)
    if not w or not h then return nil end
    return { pinnedPosition = p.pinned_position, nWidthPct = w, nHeightPct = h }
end

local function pick_language(t)
    if type(t) ~= "table" then return nil end
    if t.english then return t.english end
    for _, v in pairs(t) do return v end
    return nil
end

--- Steam's data SteamGridDB keeps: logo (hashed path), its position, clienticon.
function M.steam_meta(appid)
    local r = sgdb.get("/games/steam/" .. math.floor(appid) .. "?platformdata=steam")
    if not r.ok then return nil end
    local data = r.body.data or {}
    local ext = data.external_platform_data or {}
    local steam = type(ext.steam) == "table" and ext.steam[1] or {}
    local m = type(steam.metadata) == "table" and steam.metadata or {}
    local logo = type(m.library_logo_full) == "table" and (pick_language(m.library_logo_full.image2x) or pick_language(m.library_logo_full.image)) or nil
    return {
        logo_file = logo,
        logo_position = M.logo_position(m.logo_position),
        clienticon = is_hash(m.clienticon) and m.clienticon or nil,
    }
end

--- Everything official for a Steam game. Logo and its position need a SteamGridDB key;
--- without one the logo falls back to Steam's unhashed path.
function M.steam(appid)
    appid = math.floor(tonumber(appid) or 0)
    if appid <= 0 then return { ok = false, error = "bad_value" } end
    local assets = M.store_assets({ appid })[tostring(appid)] or {}
    local meta = M.steam_meta(appid) or {}
    local base = M.STEAM_CDN .. "steam/apps/" .. appid .. "/"
    local out = {
        ok = true,
        source = "steam",
        capsule = assets.capsule,
        header = assets.header,
        hero = assets.hero,
        logo = meta.logo_file and (base .. meta.logo_file) or (base .. "logo.png"),
        logo_position = meta.logo_position,
    }
    if meta.clienticon then
        out.icon = M.COMMUNITY .. appid .. "/" .. meta.clienticon .. ".ico"
    elseif assets.icon_hash then
        out.icon = M.COMMUNITY .. appid .. "/" .. assets.icon_hash .. ".jpg"
    end
    return out
end

-- GOG GamesDB ------------------------------------------------------------------

M.GOG_PLATFORMS = { steam = true, epic = true, gog = true, origin = true, uplay = true, battlenet = true, xboxone = true }

local function gog_fmt(v)
    return type(v) == "table" and type(v.url_format) == "string" and v.url_format or nil
end

function M.gog_url(format, ext)
    if not format then return nil end
    return (format:gsub("{formatter}", ""):gsub("{ext}", ext))
end

--- Official artwork from GOG GamesDB. Its data is uneven: an image that only
--- repeats the cover (logo, icon) is dropped.
function M.parse_gog(body)
    local g = type(body) == "table" and body.game
    if type(g) ~= "table" then return nil end
    local cover = gog_fmt(g.vertical_cover) or gog_fmt(g.cover)
    local bg = gog_fmt(g.background)
    local wide = gog_fmt(g.horizontal_artwork)
    local logo = gog_fmt(g.logo)
    local icon = gog_fmt(g.square_icon) or gog_fmt(g.icon)
    local function distinct(f) return f and f ~= cover and f ~= bg and f or nil end
    return {
        ok = true,
        source = "gog",
        capsule = M.gog_url(cover, "jpg"),
        hero = M.gog_url(bg, "jpg"),
        header = M.gog_url(distinct(wide), "jpg"),
        logo = M.gog_url(distinct(logo), "png"),
        icon = M.gog_url(distinct(icon), "png"),
    }
end

function M.gog(platform, id)
    if not M.GOG_PLATFORMS[platform] or type(id) ~= "string" or id == "" then
        return { ok = false, error = "bad_value" }
    end
    local r = web.get_json("https://gamesdb.gog.com/platforms/" .. platform .. "/external_releases/" .. utils.url_encode(id))
    if not r.ok then return r end
    return M.parse_gog(r.body) or { ok = false, error = "not_found" }
end

--- Steam appid of a SteamGridDB game, if SteamGridDB links it to Steam.
function M.steam_appid_of(game_id)
    local r = sgdb.get("/games/id/" .. math.floor(game_id) .. "?platformdata=steam")
    if not r.ok then return nil end
    local ext = (r.body.data or {}).external_platform_data or {}
    local steam = type(ext.steam) == "table" and ext.steam[1]
    return steam and tonumber(steam.id) or nil
end

return M
