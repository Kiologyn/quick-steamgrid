-- Image downloads. Millennium returns at most 8 MB from Lua to the frontend, so a
-- downloaded image stays on disk and the frontend reads it in base64 chunks.

local millennium = require("millennium")
local http       = require("http")
local fs         = require("fs")
local utils      = require("utils")

local M = {}

-- Raw bytes per chunk: a multiple of 3, so base64 chunks concatenate cleanly (4 MB of base64).
M.CHUNK = 3 * 1024 * 1024

local files = {}
local next_id = 0

local function cache_dir()
    local dir = fs.join(millennium.steam_path(), "millennium", "config", "quick-steamgrid", "cache")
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

--- Image type from the first bytes.
function M.sniff(head)
    if not head or #head < 4 then return nil end
    if head:sub(1, 8) == "\137PNG\r\n\26\n" then return "image/png" end
    if head:sub(1, 3) == "\255\216\255" then return "image/jpeg" end
    if head:sub(1, 4) == "RIFF" and head:sub(9, 12) == "WEBP" then return "image/webp" end
    if head:sub(1, 4) == "GIF8" then return "image/gif" end
    if head:sub(1, 4) == "\0\0\1\0" then return "image/x-icon" end
    return nil
end

--- Downloads url into the cache. Returns { ok, id, size, mime, chunks } or { ok = false, error }.
function M.prepare(url)
    if type(url) ~= "string" or not url:match("^https://") then
        return { ok = false, error = "bad_url" }
    end
    next_id = next_id + 1
    local id = tostring(next_id)
    local path = fs.join(cache_dir(), "download-" .. id .. ".bin")
    local res, err = http.download(url, path)
    if not res then return { ok = false, error = "network", detail = tostring(err) } end
    if res.status ~= 200 then
        os.remove(path)
        return { ok = false, error = "http_" .. tostring(res.status) }
    end
    local data = read_binary(path)
    if not data then return { ok = false, error = "read_failed" } end
    local mime = M.sniff(data:sub(1, 16))
    if not mime then
        os.remove(path)
        return { ok = false, error = "not_image" }
    end
    files[id] = { path = path, size = #data }
    return { ok = true, id = id, size = #data, mime = mime, chunks = math.ceil(#data / M.CHUNK) }
end

--- Makes a file on disk readable in chunks like a download (history restores).
--- The file is deleted on release.
function M.register(path)
    local data = read_binary(path)
    if not data then return { ok = false, error = "not_found" } end
    local mime = M.sniff(data:sub(1, 16))
    if not mime then return { ok = false, error = "not_image" } end
    next_id = next_id + 1
    local id = tostring(next_id)
    files[id] = { path = path, size = #data }
    return { ok = true, id = id, size = #data, mime = mime, chunks = math.ceil(#data / M.CHUNK) }
end

--- "b64:" + base64 of chunk `index` (0-based) of a prepared file, or "" if there is none.
--- The prefix keeps Millennium from parsing an all-digit chunk as a JSON number.
function M.chunk(id, index)
    local f = files[tostring(id)]
    if not f then return "" end
    local h = io.open(f.path, "rb")
    if not h then return "" end
    h:seek("set", math.floor(index) * M.CHUNK)
    local data = h:read(M.CHUNK)
    h:close()
    return data and ("b64:" .. utils.base64_encode(data)) or ""
end

function M.release(id)
    local f = files[tostring(id)]
    if f then
        os.remove(f.path)
        files[tostring(id)] = nil
    end
end

--- Removes leftovers of earlier sessions.
function M.clean_cache()
    local dir = cache_dir()
    for _, e in ipairs(fs.list(dir) or {}) do
        if e.is_file and e.name:match("^download%-") then os.remove(fs.join(dir, e.name)) end
    end
end

return M
