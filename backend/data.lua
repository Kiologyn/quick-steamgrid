-- Data: export and import of artwork, cleanup.

local millennium = require("millennium")
local fs         = require("fs")
local json       = require("json")

local M = {}

local function plugin_dir(...)
    local d = fs.join(millennium.steam_path(), "millennium", "config", "quick-steamgrid", ...)
    if not fs.exists(d) then fs.create_directories(d) end
    return d
end

M.plugin_dir = plugin_dir

local function read_binary(path)
    local f = io.open(path, "rb")
    if not f then return nil end
    local data = f:read("*a")
    f:close()
    return data
end

local function write_binary(path, data)
    local f = io.open(path, "wb")
    if not f then return false end
    f:write(data)
    f:close()
    return true
end

local function copy(from, to)
    local data = read_binary(from)
    return data ~= nil and write_binary(to, data)
end

local function valid_account(id)
    return type(id) == "string" and id:match("^%d+$") ~= nil
end

local function grid_dir(account_id)
    return fs.join(millennium.steam_path(), "userdata", account_id, "config", "grid")
end

-- Artwork files in the grid folder: {appid}{p|_hero|_logo|_icon|}.{png|jpg|...} and {appid}.json.
function M.is_artwork_file(name)
    return name:match("^%d+p?%.%a+$") ~= nil
        or name:match("^%d+_hero%.%a+$") ~= nil
        or name:match("^%d+_logo%.%a+$") ~= nil
        or name:match("^%d+_icon%.%a+$") ~= nil
end

local CONFIG_KEYS = { "games", "icons", "skip" }

--- Copies the user's custom artwork, the plugin's icons and its game data into a new
--- folder export-<time>. Returns { ok, path, files }.
function M.export(account_id)
    if not valid_account(account_id) then return { ok = false, error = "no_user" } end
    local name = "export-" .. os.date("%Y%m%d-%H%M%S")
    local root = plugin_dir("exports", name)
    local files = 0
    local grid = grid_dir(account_id)
    local out_grid = fs.join(root, "grid")
    fs.create_directories(out_grid)
    for _, e in ipairs(fs.exists(grid) and fs.list(grid) or {}) do
        if e.is_file and M.is_artwork_file(e.name) and copy(fs.join(grid, e.name), fs.join(out_grid, e.name)) then
            files = files + 1
        end
    end
    local icons = plugin_dir("icons")
    local out_icons = fs.join(root, "icons")
    fs.create_directories(out_icons)
    for _, e in ipairs(fs.list(icons) or {}) do
        if e.is_file and copy(fs.join(icons, e.name), fs.join(out_icons, e.name)) then files = files + 1 end
    end
    local config = { version = 1, created = os.time() }
    for _, k in ipairs(CONFIG_KEYS) do config[k] = millennium.config.get(k) end
    write_binary(fs.join(root, "quick-steamgrid.json"), json.encode(config))
    return { ok = true, path = root, name = name, files = files }
end

--- Exports found in the plugin's folder, newest first.
function M.exports()
    local out = {}
    local d = plugin_dir("exports")
    for _, e in ipairs(fs.list(d) or {}) do
        if not e.is_file and e.name:match("^export%-") and fs.exists(fs.join(d, e.name, "quick-steamgrid.json")) then
            table.insert(out, e.name)
        end
    end
    table.sort(out, function(a, b) return a > b end)
    return out
end

local function merge(into, from)
    if type(from) ~= "table" then return into end
    into = type(into) == "table" and into or {}
    for k, v in pairs(from) do into[k] = v end
    return into
end

--- Restores an export: artwork files back into the grid folder (Steam shows them
--- after a restart), the plugin's icons and its game data (merged).
function M.import(account_id, name)
    if not valid_account(account_id) then return { ok = false, error = "no_user" } end
    if type(name) ~= "string" or not name:match("^export%-[%d%-]+$") then return { ok = false, error = "bad_value" } end
    local root = fs.join(plugin_dir("exports"), name)
    local text = read_binary(fs.join(root, "quick-steamgrid.json"))
    if not text then return { ok = false, error = "not_found" } end
    local ok, config = pcall(json.decode, text)
    if not ok or type(config) ~= "table" then return { ok = false, error = "bad_value" } end
    local files = 0
    local grid = grid_dir(account_id)
    if not fs.exists(grid) then fs.create_directories(grid) end
    local in_grid = fs.join(root, "grid")
    for _, e in ipairs(fs.exists(in_grid) and fs.list(in_grid) or {}) do
        if e.is_file and M.is_artwork_file(e.name) and copy(fs.join(in_grid, e.name), fs.join(grid, e.name)) then
            files = files + 1
        end
    end
    local in_icons = fs.join(root, "icons")
    local icons = plugin_dir("icons")
    for _, e in ipairs(fs.exists(in_icons) and fs.list(in_icons) or {}) do
        if e.is_file and copy(fs.join(in_icons, e.name), fs.join(icons, e.name)) then files = files + 1 end
    end
    for _, k in ipairs(CONFIG_KEYS) do
        if config[k] ~= nil then millennium.config.set(k, merge(millennium.config.get(k), config[k])) end
    end
    return { ok = true, files = files }
end

--- Removes downloads and other temporary files.
function M.clean_cache()
    local d = plugin_dir("cache")
    local removed = 0
    for _, e in ipairs(fs.list(d) or {}) do
        if e.is_file and os.remove(fs.join(d, e.name)) then removed = removed + 1 end
    end
    return { ok = true, removed = removed }
end

return M
