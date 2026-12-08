-- Custom icons and their registry.
--
-- Steam games: Steam has no API for their icons, so the plugin keeps the image in the
-- user's grid folder ({appid}_icon.png, served by Steam at /customimages/) and the
-- frontend shows it in place of Steam's icon while the plugin runs.
-- Shortcuts (non-Steam games): a real .ico in the plugin's folder, set with Steam's
-- own SetShortcutIcon, so Windows shortcuts can use it too.
--
-- Registry (plugin config "icons"): appid → { v = version, kind = "game"|"shortcut",
-- orig = shortcut icon before the first change, exe = shortcut target }.

local millennium = require("millennium")
local fs         = require("fs")
local utils      = require("utils")

local M = {}

local function plugin_dir(...)
    local dir = fs.join(millennium.steam_path(), "millennium", "config", "quick-steamgrid", ...)
    if not fs.exists(dir) then fs.create_directories(dir) end
    return dir
end

local function read_binary(path)
    local f = io.open(path, "rb")
    if not f then return nil end
    local data = f:read("*a")
    f:close()
    return data
end

local function write_binary(path, data)
    local tmp = path .. ".tmp"
    local f = io.open(tmp, "wb")
    if not f then return false end
    f:write(data)
    f:close()
    os.remove(path)
    if os.rename(tmp, path) then return true end
    -- No rename: write in place.
    os.remove(tmp)
    f = io.open(path, "wb")
    if not f then return false end
    f:write(data)
    f:close()
    return true
end

local function valid_account(id)
    return type(id) == "string" and id:match("^%d+$") ~= nil
end

local function user_config(account_id, ...)
    return fs.join(millennium.steam_path(), "userdata", account_id, "config", ...)
end

function M.icons_dir()
    return plugin_dir("icons")
end

-- Registry ---------------------------------------------------------------------

function M.registry()
    local r = millennium.config.get("icons")
    return type(r) == "table" and r or {}
end

local function save_registry(r)
    millennium.config.set("icons", r)
end

local function key(appid)
    return tostring(math.floor(tonumber(appid) or 0))
end

-- shortcuts.vdf (binary KeyValues: 0x00 map, 0x01 string, 0x02 int32, 0x08 end) ------

function M.parse_kv(s, pos)
    local obj = {}
    pos = pos or 1
    while pos <= #s do
        local t = s:byte(pos)
        pos = pos + 1
        if t == 8 then return obj, pos end
        local z = s:find("\0", pos, true)
        if not z then break end
        local name = s:sub(pos, z - 1):lower()
        pos = z + 1
        if t == 0 then
            obj[name], pos = M.parse_kv(s, pos)
        elseif t == 1 then
            z = s:find("\0", pos, true)
            if not z then break end
            obj[name] = s:sub(pos, z - 1)
            pos = z + 1
        elseif t == 2 then
            local b1, b2, b3, b4 = s:byte(pos, pos + 3)
            if not b4 then break end
            obj[name] = b1 + b2 * 256 + b3 * 65536 + b4 * 16777216
            pos = pos + 4
        else
            break
        end
    end
    return obj, pos
end

--- The shortcut's icon and exe from shortcuts.vdf, or nil.
function M.shortcut(account_id, appid)
    local data = read_binary(user_config(account_id, "shortcuts.vdf"))
    if not data then return nil end
    local ok, root = pcall(M.parse_kv, data, 1)
    if not ok or type(root.shortcuts) ~= "table" then return nil end
    local want = tonumber(appid)
    for _, sc in pairs(root.shortcuts) do
        if type(sc) == "table" and tonumber(sc.appid) == want then
            return { icon = sc.icon or "", exe = (sc.exe or ""):gsub('^"(.*)"$', "%1") }
        end
    end
    return nil
end

local function is_ours(path)
    return type(path) == "string" and path:lower():find("quick-steamgrid", 1, true) ~= nil
end

local function remove_shortcut_files(appid, keep)
    local dir = M.icons_dir()
    local prefix = key(appid) .. "-"
    for _, e in ipairs(fs.list(dir) or {}) do
        if e.is_file and e.name:sub(1, #prefix) == prefix and e.name ~= keep then
            os.remove(fs.join(dir, e.name))
        end
    end
end

-- Operations -------------------------------------------------------------------

--- Saves a Steam game's icon (PNG) into the grid folder.
function M.set_game(account_id, appid, b64)
    if not valid_account(account_id) then return { ok = false, error = "no_user" } end
    local bytes = utils.base64_decode(b64 or "")
    if not bytes or #bytes == 0 then return { ok = false, error = "bad_value" } end
    local dir = user_config(account_id, "grid")
    if not fs.exists(dir) then fs.create_directories(dir) end
    if not write_binary(fs.join(dir, key(appid) .. "_icon.png"), bytes) then
        return { ok = false, error = "write_failed" }
    end
    local r = M.registry()
    local v = utils.time_ms()
    r[key(appid)] = { v = v, kind = "game" }
    save_registry(r)
    return { ok = true, v = v }
end

--- Saves a shortcut's icon (.ico). The frontend then points the shortcut at `path`.
function M.set_shortcut(account_id, appid, b64)
    local bytes = utils.base64_decode(b64 or "")
    if not bytes or #bytes == 0 then return { ok = false, error = "bad_value" } end
    local v = utils.time_ms()
    -- A new name each time: Windows and Steam cache icons by path.
    local name = key(appid) .. "-" .. v .. ".ico"
    local path = fs.join(M.icons_dir(), name)
    if not write_binary(path, bytes) then return { ok = false, error = "write_failed" } end
    remove_shortcut_files(appid, name)

    local r = M.registry()
    local entry = r[key(appid)]
    if type(entry) ~= "table" or entry.kind ~= "shortcut" then
        -- First change: remember what to go back to.
        local sc = valid_account(account_id) and M.shortcut(account_id, appid) or nil
        entry = { kind = "shortcut" }
        if sc then
            entry.orig = not is_ours(sc.icon) and sc.icon or ""
            entry.exe = sc.exe
        end
    end
    entry.v = v
    r[key(appid)] = entry
    save_registry(r)
    return { ok = true, v = v, path = path }
end

--- Forgets the custom icon. For a shortcut returns `restore`: the path to set back
--- (its old icon, else its exe; "" if unknown).
function M.reset(account_id, appid)
    local r = M.registry()
    local entry = r[key(appid)]
    local out = { ok = true }
    if type(entry) == "table" and entry.kind == "shortcut" then
        local restore = entry.orig
        if not restore or restore == "" then restore = entry.exe end
        if (not restore or restore == "") and valid_account(account_id) then
            local sc = M.shortcut(account_id, appid)
            restore = sc and (not is_ours(sc.icon) and sc.icon ~= "" and sc.icon or sc.exe) or ""
        end
        out.restore = restore or ""
        remove_shortcut_files(appid)
    elseif valid_account(account_id) then
        os.remove(user_config(account_id, "grid", key(appid) .. "_icon.png"))
    end
    r[key(appid)] = nil
    save_registry(r)
    return out
end

return M
