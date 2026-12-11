-- SteamGridDB API v2 client. The key lives in the plugin config ("sgdbKey"),
-- set from the settings page; the frontend never sends it.

local millennium = require("millennium")
local http       = require("http")
local json       = require("json")
local utils      = require("utils")
local logger     = require("logger")

local API = "https://www.steamgriddb.com/api/v2"
local CACHE_MS = 10 * 60 * 1000
local USER_AGENT = "QuickSteamGrid"

local M = {}

local cache = {}

local function result(t) return json.encode(t) end

M.result = result

--- Builds "a=1&b=2" from a table, skipping nil and empty values, keys sorted for stable cache keys.
function M.query_string(params)
    local keys = {}
    for k, v in pairs(params or {}) do
        if v ~= nil and v ~= "" then table.insert(keys, k) end
    end
    table.sort(keys)
    local parts = {}
    for _, k in ipairs(keys) do
        table.insert(parts, k .. "=" .. utils.url_encode(tostring(params[k])))
    end
    return table.concat(parts, "&")
end

--- Maps an HTTP status to an error code the frontend translates.
function M.error_code(status)
    if status == 401 or status == 403 then return "unauthorized" end
    if status == 404 then return "not_found" end
    if status == 429 then return "rate_limited" end
    if status >= 500 then return "server" end
    return "http_" .. tostring(status)
end

local function key(override)
    if override and override ~= "" then return override end
    local k = millennium.config.get("sgdbKey")
    if type(k) == "string" and k ~= "" then return k end
    return nil
end

--- GET path (with query) from the API. Returns a table: { ok, status, body | error }.
function M.get(path, key_override, no_cache)
    local k = key(key_override)
    if not k then return { ok = false, error = "no_key" } end

    local url = API .. path
    local now = utils.time_ms()
    local hit = cache[url]
    if not no_cache and hit and now - hit.at < CACHE_MS then return hit.value end

    local res, err = http.request(url, {
        headers = { Authorization = "Bearer " .. k, Accept = "application/json" },
        timeout = 20,
        user_agent = USER_AGENT,
    })
    if not res then
        logger:warn("SGDB request failed: " .. tostring(err))
        return { ok = false, error = "network", detail = tostring(err) }
    end

    local ok_body, body = pcall(json.decode, res.body or "")
    -- 207: a request for several games at once (each has its own status inside).
    if (res.status ~= 200 and res.status ~= 207) or not ok_body or type(body) ~= "table" or body.success == false then
        local detail = ok_body and type(body) == "table" and body.errors and table.concat(body.errors, "; ") or nil
        local code = (res.status == 200 or res.status == 207) and "bad_response" or M.error_code(res.status)
        return { ok = false, status = res.status, error = code, detail = detail }
    end

    local value = { ok = true, status = res.status, body = body }
    cache[url] = { at = now, value = value }
    return value
end

function M.clear_cache()
    cache = {}
end

--- SteamGridDB serves a placeholder ("removed in response to a DMCA takedown
--- notice") for removed images; the API marks them locked, with a "?" at the end
--- of the URL.
function M.removed(i)
    return i.lock == true and type(i.url) == "string" and i.url:sub(-1) == "?"
end

--- Whether the request left this image out. SteamGridDB marks images that may
--- trigger epilepsy but ignores the `epilepsy` parameter (checked in December
--- 2026), so those are dropped here.
function M.filtered(i, params)
    return i.epilepsy == true and params.epilepsy == "false"
end

--- Counts the images behind a filter: { ok, available, removed }. The API's own
--- total is no use here: it includes removed images and counts an .ico once per
--- size in it. Pages are cached, so the grid's own loads cost nothing after this.
function M.count(fetch_page, params)
    local available, gone = 0, 0
    for page = 0, 39 do
        local r = fetch_page(page)
        if not r.ok then return r end
        local data = r.body.data or {}
        for _, i in ipairs(data) do
            if M.removed(i) then
                gone = gone + 1
            elseif not M.filtered(i, params) then
                available = available + 1
            end
        end
        local limit = tonumber(r.body.limit) or 50
        if #data == 0 or (page + 1) * limit >= (tonumber(r.body.total) or 0) then break end
    end
    return { ok = true, available = available, removed = gone }
end

return M
