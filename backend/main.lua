local logger     = require("logger")
local millennium = require("millennium")
local utils      = require("utils")

-- Phase 0: technical checks. Removed once the real backend lands.
require("spikes")

local function on_load()
    logger:info("Quick SteamGrid loaded, Millennium " .. millennium.version())
    millennium.ready()
end

local function on_unload()
    logger:info("Quick SteamGrid unloaded")
end

local function on_frontend_loaded()
    local start = utils.time_ms()
    local ok, result = pcall(millennium.call_frontend_method, "spikeFromLua", { "ping-from-lua", 42 })
    spike_note("lua_to_ts", { ok = ok, result = result, ms = utils.time_ms() - start })
end

return {
    on_load = on_load,
    on_unload = on_unload,
    on_frontend_loaded = on_frontend_loaded,
}
