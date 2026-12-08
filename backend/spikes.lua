-- Phase 0 checks: bridge limits, downloads, binary-safe file IO, Steam data files.
-- Every function returns a JSON string so the frontend sees errors as data.

local logger     = require("logger")
local millennium = require("millennium")
local utils      = require("utils")
local fs         = require("fs")
local http       = require("http")
local json       = require("json")

local notes = {}

--- Stores a result produced on the Lua side; the frontend reads it with spike_ping.
function spike_note(name, data)
    notes[name] = data
end

local function data_dir()
    local dir = fs.join(millennium.steam_path(), "millennium", "config", "quick-steamgrid")
    if not fs.exists(dir) then
        fs.create_directories(dir)
    end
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
    local f, err = io.open(path, "wb")
    if not f then return false, err end
    f:write(data)
    f:close()
    return true
end

local function guarded(fn)
    local ok, result = pcall(fn)
    if ok then return json.encode(result) end
    logger:error("spike failed: " .. tostring(result))
    return json.encode({ error = tostring(result) })
end

---@ffi
---@param msg string
---@return string
function spike_ping(msg)
    return guarded(function()
        return {
            echo = msg,
            millennium = millennium.version(),
            steam_path = millennium.steam_path(),
            lua = jit and jit.version or _VERSION,
            os = jit and jit.os or "unknown",
            has_http_download = type(http.download) == "function",
            has_io_open = type(io) == "table" and type(io.open) == "function",
            data_dir = data_dir(),
            notes = notes,
        }
    end)
end

---@ffi
---@param payload string
---@return string
function spike_echo_len(payload)
    return guarded(function()
        return { len = #payload, head = payload:sub(1, 12), tail = payload:sub(-12) }
    end)
end

---@ffi
---@param mb number
---@return string
function spike_make_payload(mb)
    local kb = string.rep("QUJD", 256) -- 1 KiB of base64-like text
    return string.rep(kb, math.floor(mb * 1024))
end

---@ffi
---@param url string
---@return string
function spike_download(url)
    return guarded(function()
        local path = fs.join(data_dir(), "spike-download.bin")
        local t0 = utils.time_ms()
        local res, err = http.download(url, path)
        if not res then
            return { ok = false, err = tostring(err) }
        end
        local t1 = utils.time_ms()
        local data = read_binary(path) or ""
        local b64 = utils.base64_encode(data)
        local t2 = utils.time_ms()
        local via_read_file = utils.read_file(path)
        os.remove(path)

        -- http.get keeps the body as a C string; check whether binary survives.
        local got = http.get(url)
        return {
            ok = true,
            status = res.status,
            bytes_written = res.bytes_written,
            read_bytes = #data,
            read_file_bytes = via_read_file and #via_read_file or -1,
            http_get_bytes = got and #got.body or -1,
            b64_len = #b64,
            ms_download = t1 - t0,
            ms_base64 = t2 - t1,
            b64 = b64,
        }
    end)
end

---@ffi
---@param name string
---@param b64 string
---@return string
function spike_write_b64(name, b64)
    return guarded(function()
        local bytes = utils.base64_decode(b64)
        local dir = fs.join(data_dir(), "spike")
        if not fs.exists(dir) then fs.create_directories(dir) end
        local path = fs.join(dir, name)
        assert(write_binary(path, bytes))
        local wf_path = path .. ".write_file"
        utils.write_file(wf_path, bytes)
        local result = {
            path = path,
            decoded = #bytes,
            on_disk = fs.file_size(path),
            write_file_on_disk = fs.file_size(wf_path),
        }
        os.remove(wf_path)
        return result
    end)
end

---@ffi
---@param account_id string
---@return string
function spike_grid_files(account_id)
    return guarded(function()
        local dir = fs.join(millennium.steam_path(), "userdata", account_id, "config", "grid")
        local out = { dir = dir, exists = fs.exists(dir), icons = {}, capsules = {}, total = 0 }
        if not out.exists then return out end
        for _, e in ipairs(fs.list(dir) or {}) do
            if e.is_file then
                out.total = out.total + 1
                if e.name:match("^%d+_icon%.") and #out.icons < 5 then
                    table.insert(out.icons, e.name)
                elseif e.name:match("^%d+p%.") and #out.capsules < 3 then
                    table.insert(out.capsules, e.name)
                end
            end
        end
        return out
    end)
end

-- Binary KeyValues (shortcuts.vdf): 0x00 map, 0x01 string, 0x02 int32, 0x08 end.
local function parse_kv(s, pos)
    local obj = {}
    while pos <= #s do
        local t = s:byte(pos)
        pos = pos + 1
        if t == 8 then return obj, pos end
        local z = s:find("\0", pos, true)
        if not z then break end
        local key = s:sub(pos, z - 1):lower()
        pos = z + 1
        if t == 0 then
            obj[key], pos = parse_kv(s, pos)
        elseif t == 1 then
            z = s:find("\0", pos, true)
            obj[key] = s:sub(pos, z - 1)
            pos = z + 1
        elseif t == 2 then
            local b1, b2, b3, b4 = s:byte(pos, pos + 3)
            obj[key] = b1 + b2 * 256 + b3 * 65536 + b4 * 16777216
            pos = pos + 4
        else
            break
        end
    end
    return obj, pos
end

---@ffi
---@param account_id string
---@return string
function spike_shortcuts(account_id)
    return guarded(function()
        local path = fs.join(millennium.steam_path(), "userdata", account_id, "config", "shortcuts.vdf")
        local data = read_binary(path)
        if not data then return { exists = false, list = {} } end
        local root = parse_kv(data, 1)
        local list = {}
        for _, sc in pairs(root.shortcuts or {}) do
            if type(sc) == "table" then
                table.insert(list, { appid = sc.appid, name = sc.appname, icon = sc.icon or "", exe = sc.exe })
            end
        end
        return { exists = true, list = list }
    end)
end

---@ffi
---@param name string file name, letters/digits/dash only
---@param text string
---@return string
function spike_save_report(name, text)
    name = tostring(name):gsub("[^%w%-]", "")
    if name == "" then name = "spike-report" end
    local path = fs.join(data_dir(), name .. ".json")
    write_binary(path, text)
    return path
end
