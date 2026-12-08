-- Keyless JSON requests (Steam Store, GOG GamesDB) with a small in-memory cache.

local http   = require("http")
local json   = require("json")
local utils  = require("utils")
local logger = require("logger")

local M = {}

local cache = {}

--- GET a JSON document. Returns { ok, body } or { ok = false, error, status }.
function M.get_json(url, ttl_ms)
    local now = utils.time_ms()
    local hit = cache[url]
    if hit and now - hit.at < (ttl_ms or 3600000) then return hit.value end
    local res, err = http.request(url, { timeout = 20, user_agent = "QuickSteamGrid", headers = { Accept = "application/json" } })
    if not res then
        logger:warn("request failed: " .. tostring(err))
        return { ok = false, error = "network", detail = tostring(err) }
    end
    if res.status == 404 then return { ok = false, error = "not_found", status = 404 } end
    local ok, body = pcall(json.decode, res.body or "")
    if res.status ~= 200 or not ok or type(body) ~= "table" then
        return { ok = false, error = res.status == 200 and "bad_response" or ("http_" .. tostring(res.status)), status = res.status }
    end
    local value = { ok = true, body = body }
    cache[url] = { at = now, value = value }
    return value
end

function M.clear_cache()
    cache = {}
end

return M
