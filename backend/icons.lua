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
local exeicon    = require("exeicon")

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
            return { icon = sc.icon or "", exe = (sc.exe or ""):gsub('^"(.*)"$', "%1"), launch = sc.launchoptions or "", name = sc.appname or "" }
        end
    end
    return nil
end

local function is_ours(path)
    return type(path) == "string" and path:lower():find("quick-steamgrid", 1, true) ~= nil
end

--- Removes a shortcut's old .ico files except `keep` and `keep2` (file names).
local function remove_shortcut_files(appid, keep, keep2)
    local dir = M.icons_dir()
    local prefix = key(appid) .. "-"
    for _, e in ipairs(fs.list(dir) or {}) do
        if e.is_file and e.name:sub(1, #prefix) == prefix and e.name ~= keep and e.name ~= keep2 then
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
    local old = r[key(appid)]
    -- Keep the deep placement: the frontend re-applies it with the new image.
    r[key(appid)] = { v = v, kind = "game", deep = type(old) == "table" and old.deep or nil }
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
    -- Steam writes shortcuts.vdf when it likes: keep the file it still points to, so
    -- a restart before it saves the new path does not lose the icon.
    local sc = valid_account(account_id) and M.shortcut(account_id, appid) or nil
    local pointed = sc and is_ours(sc.icon) and sc.icon:match("([^/\\]+)$") or nil
    remove_shortcut_files(appid, name, pointed)

    local r = M.registry()
    local entry = r[key(appid)]
    if type(entry) ~= "table" or entry.kind ~= "shortcut" then
        -- First change: remember what to go back to.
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

-- Deep mode (off by default) -----------------------------------------------------
-- Also replaces Steam's own files for a Steam game, so the icon shows without the
-- plugin too: the library cache (appcache/librarycache/{appid}/{icon_hash}.jpg) and
-- the .ico Windows shortcuts of the game use (steam/games/{clienticon}.ico).
-- Steam may put its file back, so deep_check rewrites ours when the plugin loads.
-- The originals are kept and restored on reset.

local function is_hash(s)
    return type(s) == "string" and #s == 40 and s:match("^%x+$") ~= nil
end

local function deep_dir(appid)
    return plugin_dir("deep", key(appid))
end

local function deep_targets(appid, icon_hash, clienticon)
    local steam = millennium.steam_path()
    local list = {}
    if is_hash(icon_hash) then
        table.insert(list, {
            target = fs.join(steam, "appcache", "librarycache", key(appid), icon_hash .. ".jpg"),
            ours = "icon.png",
            backup = "orig-" .. icon_hash .. ".jpg",
        })
    end
    if is_hash(clienticon) then
        table.insert(list, {
            target = fs.join(steam, "steam", "games", clienticon .. ".ico"),
            ours = "icon.ico",
            backup = "orig-" .. clienticon .. ".ico",
        })
    end
    return list
end

--- Puts Steam's originals back and forgets the deep files of an entry.
local function deep_undo(appid, entry)
    if type(entry) ~= "table" or type(entry.deep) ~= "table" then return end
    local dir = deep_dir(appid)
    for _, f in ipairs(entry.deep.files or {}) do
        local orig = f.backup and read_binary(fs.join(dir, f.backup))
        if orig then write_binary(f.target, orig) else os.remove(f.target) end
    end
    for _, e in ipairs(fs.list(dir) or {}) do
        if e.is_file then os.remove(fs.join(dir, e.name)) end
    end
    entry.deep = nil
end

--- Saves our copies (when given) and places them over Steam's files.
--- Empty b64 reuses the saved copies: used when the game's icon_hash changed.
function M.deep_apply(appid, icon_hash, clienticon, png_b64, ico_b64)
    local r = M.registry()
    local entry = r[key(appid)]
    if type(entry) ~= "table" or entry.kind ~= "game" then return { ok = false, error = "no_icon" } end
    local dir = deep_dir(appid)
    local copies = { ["icon.png"] = png_b64, ["icon.ico"] = ico_b64 }
    -- Undo the old placement first (other hashes), keeping our copies.
    if type(entry.deep) == "table" then
        for _, f in ipairs(entry.deep.files or {}) do
            local orig = f.backup and read_binary(fs.join(dir, f.backup))
            if orig then write_binary(f.target, orig) else os.remove(f.target) end
            if f.backup then os.remove(fs.join(dir, f.backup)) end
        end
    end
    for name, b64 in pairs(copies) do
        if type(b64) == "string" and b64 ~= "" then
            local bytes = utils.base64_decode(b64)
            if not bytes or #bytes == 0 or not write_binary(fs.join(dir, name), bytes) then
                return { ok = false, error = "write_failed" }
            end
        end
    end
    local placed = {}
    for _, t in ipairs(deep_targets(appid, icon_hash, clienticon)) do
        local ours = read_binary(fs.join(dir, t.ours))
        if ours then
            local orig = read_binary(t.target)
            if orig then
                write_binary(fs.join(dir, t.backup), orig)
            else
                t.backup = nil
                -- steam/games appears only with the first shortcut Steam makes.
                local parent = t.target:match("^(.*)[/\\][^/\\]+$")
                if parent and not fs.exists(parent) then fs.create_directories(parent) end
            end
            if write_binary(t.target, ours) then
                table.insert(placed, { target = t.target, ours = t.ours, backup = t.backup })
            end
        end
    end
    entry.deep = { icon_hash = is_hash(icon_hash) and icon_hash or nil, clienticon = is_hash(clienticon) and clienticon or nil, files = placed }
    r[key(appid)] = entry
    save_registry(r)
    return { ok = true, placed = #placed }
end

--- Rewrites our files where Steam put its own back. Returns how many were fixed.
function M.deep_check()
    local fixed = 0
    for appid, entry in pairs(M.registry()) do
        if type(entry) == "table" and type(entry.deep) == "table" then
            local dir = deep_dir(appid)
            for _, f in ipairs(entry.deep.files or {}) do
                local ours = read_binary(fs.join(dir, f.ours))
                if ours and read_binary(f.target) ~= ours and write_binary(f.target, ours) then
                    fixed = fixed + 1
                end
            end
        end
    end
    return fixed
end

--- Takes deep files of a game back without forgetting its custom icon.
function M.deep_off(appid)
    local r = M.registry()
    local entry = r[key(appid)]
    deep_undo(appid, entry)
    if entry then r[key(appid)] = entry; save_registry(r) end
    return { ok = true }
end

--- The .ico a shortcut should show (nil when it has no custom icon or the file is gone).
function M.shortcut_file(appid)
    local entry = M.registry()[key(appid)]
    if type(entry) ~= "table" or entry.kind ~= "shortcut" or not entry.v then return nil end
    local path = fs.join(M.icons_dir(), key(appid) .. "-" .. string.format("%.0f", entry.v) .. ".ico")
    return fs.exists(path) and path or nil
end

--- Shortcuts with a custom icon: appid → { path, pointed } where `pointed` tells
--- whether shortcuts.vdf already points at that file.
function M.shortcut_icons(account_id)
    local out = {}
    for id, entry in pairs(M.registry()) do
        if type(entry) == "table" and entry.kind == "shortcut" then
            local path = M.shortcut_file(id)
            if path then
                local sc = valid_account(account_id) and M.shortcut(account_id, id) or nil
                local norm = function(x) return x:gsub("/", "\\"):lower() end
                out[id] = { path = path, pointed = sc ~= nil and norm(sc.icon) == norm(path) }
            end
        end
    end
    return out
end

--- The picture of an icon path as .ico bytes: an .ico file as it is, an .exe or
--- .dll's main icon; nil for anything else.
local function icon_bytes(path)
    if type(path) ~= "string" or path == "" then return nil end
    local plain = path:gsub('^%s*"(.-)"%s*$', "%1")
    if plain:lower():match("%.ico$") then return read_binary(plain) end
    return exeicon.extract(plain)
end

--- Forgets the custom icon. For a shortcut returns `restore`: the path to set back
--- (its old icon, else its exe; "" if unknown), and `ico`: that icon's picture as
--- .ico bytes in base64 when the plugin can read it (Steam does not always send it).
function M.reset(account_id, appid)
    local r = M.registry()
    local entry = r[key(appid)]
    local out = { ok = true }
    deep_undo(appid, entry)
    if type(entry) == "table" and entry.kind == "shortcut" then
        local restore = entry.orig
        if not restore or restore == "" then restore = entry.exe end
        if (not restore or restore == "") and valid_account(account_id) then
            local sc = M.shortcut(account_id, appid)
            restore = sc and (not is_ours(sc.icon) and sc.icon ~= "" and sc.icon or sc.exe) or ""
        end
        out.restore = restore or ""
        local bytes = icon_bytes(out.restore)
        if bytes and #bytes > 0 then out.ico = utils.base64_encode(bytes) end
        remove_shortcut_files(appid)
    elseif valid_account(account_id) then
        os.remove(user_config(account_id, "grid", key(appid) .. "_icon.png"))
    end
    r[key(appid)] = nil
    save_registry(r)
    return out
end

return M
