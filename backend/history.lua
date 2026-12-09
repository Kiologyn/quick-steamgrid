-- History of changes, for undo. Before the plugin changes a game's artwork, the file
-- it replaces (in the user's grid folder) is copied here; undo puts it back.
-- Entries: { id, appid, type, at, ext (nil: there was no custom file), run }.

local millennium = require("millennium")
local fs         = require("fs")
local json       = require("json")
local utils      = require("utils")

local M = {}

M.LIMIT = 300

-- Grid file names per Steam asset type (ELibraryAssetType; 4 = the plugin's icon).
M.SUFFIX = { [0] = "p", [1] = "_hero", [2] = "_logo", [3] = "", [4] = "_icon" }
local EXTS = { "png", "jpg", "jpeg", "webp" }

local function dir()
    local d = fs.join(millennium.steam_path(), "millennium", "config", "quick-steamgrid", "history")
    if not fs.exists(d) then fs.create_directories(d) end
    return d
end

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

local function index_path() return fs.join(dir(), "history.json") end

function M.load()
    local text = read_binary(index_path())
    if not text or text == "" then return {} end
    local ok, list = pcall(json.decode, text)
    return ok and type(list) == "table" and list or {}
end

local function save(list)
    write_binary(index_path(), json.encode(list))
end

local function file_of(e)
    return e.ext and fs.join(dir(), e.id .. "." .. e.ext) or nil
end

--- The custom file Steam uses for this type now, or nil.
function M.grid_file(account_id, appid, type_)
    local suffix = M.SUFFIX[type_]
    if not suffix or not tostring(account_id):match("^%d+$") then return nil end
    local grid = fs.join(millennium.steam_path(), "userdata", account_id, "config", "grid")
    for _, ext in ipairs(EXTS) do
        local p = fs.join(grid, math.floor(appid) .. suffix .. "." .. ext)
        if fs.exists(p) then return p, ext end
    end
    return nil
end

--- Remembers the current state of (appid, type) before a change. `run` groups bulk changes.
--- `file` overrides the file to keep: a path, or false for "no custom file" (a
--- shortcut's icon is a .ico of ours, not a grid file).
function M.backup(account_id, appid, type_, run, file)
    if not M.SUFFIX[type_] then return { ok = false, error = "bad_value" } end
    local list = M.load()
    local id = tostring(utils.time_ms()) .. "-" .. (#list + 1)
    local entry = { id = id, appid = math.floor(appid), type = type_, at = os.time(), run = run ~= "" and run or nil }
    local path, ext
    if file == nil then
        path, ext = M.grid_file(account_id, appid, type_)
    elseif file then
        path, ext = file, file:match("%.(%w+)$") or "png"
    end
    if path then
        local data = read_binary(path)
        if data and write_binary(fs.join(dir(), id .. "." .. ext), data) then entry.ext = ext end
    end
    table.insert(list, entry)
    while #list > M.LIMIT do
        local old = table.remove(list, 1)
        local f = file_of(old)
        if f then os.remove(f) end
    end
    save(list)
    return { ok = true, id = id }
end

--- Newest first; only one game's when appid is given, one run's when run is given.
function M.list(appid, run)
    local out = {}
    local list = M.load()
    for i = #list, 1, -1 do
        local e = list[i]
        if (not appid or appid == 0 or e.appid == appid) and (not run or run == "" or e.run == run) then
            table.insert(out, e)
        end
    end
    return out
end

--- Takes an entry out of the history. Returns it with `path` of the saved file
--- (the frontend restores it and then calls drop_file), or without one when the
--- state before was "no custom file".
function M.take(id)
    local list = M.load()
    for i, e in ipairs(list) do
        if e.id == id then
            table.remove(list, i)
            save(list)
            e.path = file_of(e)
            return { ok = true, entry = e }
        end
    end
    return { ok = false, error = "not_found" }
end

function M.drop_file(path)
    if type(path) == "string" and path:find(dir(), 1, true) == 1 then os.remove(path) end
end

function M.clear()
    for _, e in ipairs(M.load()) do
        local f = file_of(e)
        if f then os.remove(f) end
    end
    save({})
end

return M
