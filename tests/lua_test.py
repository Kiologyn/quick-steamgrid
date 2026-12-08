"""Backend tests on LuaJIT (lupa) with Millennium's modules replaced by small fakes.

Run: python tests/lua_test.py
"""

import base64
import os
import sys
import tempfile
import unittest

from lupa.luajit21 import LuaRuntime  # Millennium runs LuaJIT

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND = os.path.join(ROOT, "backend").replace("\\", "/")

FAKES = r"""
local tmp = ...
local fakes = {}
fakes.logger = { info = function() end, warn = function() end, error = function() end }
fakes.millennium = {
    steam_path = function() return tmp end,
    config = { store = {}, get = function(k) return fakes.millennium.config.store[k] end },
}
local b64chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
fakes.utils = {
    time_ms = function() return fakes.now or 0 end,
    trim = function(s) return (s:gsub('^%s+', ''):gsub('%s+$', '')) end,
    url_encode = function(s) return (s:gsub('[^%w%-%._~]', function(c) return string.format('%%%02X', c:byte()) end)) end,
    base64_encode = function(data)
        return ((data:gsub('.', function(x)
            local r, b = '', x:byte()
            for i = 8, 1, -1 do r = r .. (b % 2 ^ i - b % 2 ^ (i - 1) > 0 and '1' or '0') end
            return r
        end) .. '0000'):gsub('%d%d%d?%d?%d?%d?', function(x)
            if #x < 6 then return '' end
            local c = 0
            for i = 1, 6 do c = c + (x:sub(i, i) == '1' and 2 ^ (6 - i) or 0) end
            return b64chars:sub(c + 1, c + 1)
        end) .. ({ '', '==', '=' })[#data % 3 + 1])
    end,
}
fakes.fs = {
    join = function(...) return table.concat({ ... }, '/') end,
    exists = function() return true end,
    create_directories = function() end,
    list = function() return {} end,
}
fakes.http = { calls = {} }
function fakes.http.request(url, opts)
    table.insert(fakes.http.calls, { url = url, opts = opts })
    return fakes.http.response, fakes.http.err
end
function fakes.http.download(url, path)
    local f = io.open(path, 'wb'); f:write(fakes.http.file or ''); f:close()
    return { status = fakes.http.file_status or 200 }
end
fakes.json = {
    encode = function(t) return t end,
    decode = function(s)
        if s == '' then error('empty') end
        return fakes.json.next_decoded
    end,
}
local real_require = require
require = function(name) return fakes[name] or real_require(name) end
return fakes
"""


class Backend(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp().replace("\\", "/")
        os.makedirs(os.path.join(self.tmp, "millennium", "config", "quick-steamgrid", "cache"))
        self.lua = LuaRuntime(unpack_returned_tuples=True)
        self.fakes = self.lua.execute(FAKES, self.tmp)
        self.lua.execute(f"package.path = '{BACKEND}/?.lua;' .. package.path")
        self.sgdb = self.lua.eval("require('sgdb')")
        self.images = self.lua.eval("require('images')")

    def table(self, **kw):
        t = self.lua.table()
        for k, v in kw.items():
            t[k] = v
        return t

    # sgdb.lua

    def test_query_string_sorted_skips_empty_and_encodes(self):
        q = self.sgdb.query_string(self.table(styles="material", nsfw="false", dimensions="600x900,342x482", empty=""))
        self.assertEqual(q, "dimensions=600x900%2C342x482&nsfw=false&styles=material")

    def test_error_codes(self):
        codes = {s: self.sgdb.error_code(s) for s in (401, 403, 404, 429, 500, 418)}
        self.assertEqual(codes, {401: "unauthorized", 403: "unauthorized", 404: "not_found", 429: "rate_limited", 500: "server", 418: "http_418"})

    def test_no_key_means_no_request(self):
        r = self.sgdb.get("/games/steam/620")
        self.assertEqual((r.ok, r.error), (False, "no_key"))
        self.assertEqual(len(self.fakes.http.calls), 0)

    def test_saved_key_is_sent_and_success_is_cached(self):
        self.fakes.millennium.config.store["sgdbKey"] = "secret"
        self.fakes.http.response = self.table(status=200, body="{}")
        self.fakes.json.next_decoded = self.table(success=True)
        self.sgdb.get("/games/steam/620")
        self.sgdb.get("/games/steam/620")
        calls = self.fakes.http.calls
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[1].url, "https://www.steamgriddb.com/api/v2/games/steam/620")
        self.assertEqual(calls[1].opts.headers.Authorization, "Bearer secret")

    def test_key_override_and_no_cache(self):
        self.fakes.http.response = self.table(status=200, body="{}")
        self.fakes.json.next_decoded = self.table(success=True)
        self.sgdb.get("/x", "other", True)
        self.sgdb.get("/x", "other", True)
        self.assertEqual(len(self.fakes.http.calls), 2)
        self.assertEqual(self.fakes.http.calls[1].opts.headers.Authorization, "Bearer other")

    def test_http_error_is_not_cached(self):
        self.fakes.millennium.config.store["sgdbKey"] = "k"
        self.fakes.http.response = self.table(status=401, body="{}")
        self.fakes.json.next_decoded = self.table(success=False)
        r = self.sgdb.get("/y")
        self.assertEqual((r.ok, r.error, r.status), (False, "unauthorized", 401))
        self.sgdb.get("/y")
        self.assertEqual(len(self.fakes.http.calls), 2)

    def test_network_failure(self):
        self.fakes.millennium.config.store["sgdbKey"] = "k"
        self.fakes.http.response = None
        self.fakes.http.err = "timeout"
        r = self.sgdb.get("/z")
        self.assertEqual((r.ok, r.error, r.detail), (False, "network", "timeout"))

    # images.lua

    def test_sniff(self):
        sniff = self.images.sniff
        self.assertEqual(sniff(b"\x89PNG\r\n\x1a\n...."), "image/png")
        self.assertEqual(sniff(b"\xff\xd8\xff\xe0...."), "image/jpeg")
        self.assertEqual(sniff(b"RIFF\x00\x00\x00\x00WEBPVP8 "), "image/webp")
        self.assertEqual(sniff(b"GIF89a.."), "image/gif")
        self.assertIsNone(sniff(b"<html>..."))

    def test_chunk_size_keeps_base64_joinable(self):
        self.assertEqual(self.images.CHUNK % 3, 0)

    def test_prepare_chunks_and_release(self):
        self.images.CHUNK = 6  # small chunks to exercise the split
        data = b"\x89PNG\r\n\x1a\n" + bytes(range(20))
        self.fakes.http.file = data
        r = self.images.prepare("https://cdn.example/a.png")
        self.assertTrue(r.ok)
        self.assertEqual((r.size, r.mime, r.chunks), (len(data), "image/png", 5))
        parts = [self.images.chunk(r.id, i) for i in range(r.chunks)]
        self.assertTrue(all(p.startswith("b64:") for p in parts))
        self.assertEqual(base64.b64decode("".join(p[4:] for p in parts)), data)
        self.assertEqual(self.images.chunk(r.id, 99), "")
        self.images.release(r.id)
        self.assertEqual(self.images.chunk(r.id, 0), "")

    def test_prepare_rejects_non_https_and_non_images(self):
        self.assertEqual(self.images.prepare("http://x/a.png").error, "bad_url")
        self.fakes.http.file = b"<html>nope</html>"
        self.assertEqual(self.images.prepare("https://x/a.png").error, "not_image")


if __name__ == "__main__":
    sys.exit(not unittest.main(exit=False).result.wasSuccessful())
