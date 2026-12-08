"""Backend tests on LuaJIT (lupa) with Millennium's modules replaced by small fakes.

Run: python tests/lua_test.py
"""

import base64
import os
import struct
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
    config = {
        store = {},
        get = function(k) return fakes.millennium.config.store[k] end,
        set = function(k, v) fakes.millennium.config.store[k] = v end,
    },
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


def kv_str(key, value):
    return b"\x01" + key.encode() + b"\x00" + value.encode() + b"\x00"


def kv_int(key, value):
    return b"\x02" + key.encode() + b"\x00" + struct.pack("<I", value)


def kv_map(key, *items):
    return b"\x00" + key.encode() + b"\x00" + b"".join(items) + b"\x08"


def shortcuts_vdf(*entries):
    """Binary shortcuts.vdf as Steam writes it."""
    return kv_map("shortcuts", *(kv_map(str(i), *e) for i, e in enumerate(entries))) + b"\x08"


class Backend(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp().replace("\\", "/")
        os.makedirs(os.path.join(self.tmp, "millennium", "config", "quick-steamgrid", "cache"))
        self.lua = LuaRuntime(unpack_returned_tuples=True)
        self.fakes = self.lua.execute(FAKES, self.tmp)
        self.lua.execute(f"package.path = '{BACKEND}/?.lua;' .. package.path")
        self.sgdb = self.lua.eval("require('sgdb')")
        self.images = self.lua.eval("require('images')")
        # Real listing and base64 for the icon store.
        self.fakes.fs.list = lambda d: self.lua.table_from(
            [self.table(name=n, is_file=os.path.isfile(os.path.join(d, n))) for n in os.listdir(d)] if os.path.isdir(d) else []
        )
        self.fakes.utils.base64_decode = lambda s: base64.b64decode(s)
        self.fakes.fs.exists = os.path.exists
        self.fakes.fs.create_directories = lambda d: os.makedirs(d, exist_ok=True)
        self.icons = self.lua.eval("require('icons')")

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

    # icons.lua

    ACCOUNT = "123"

    def user_file(self, *parts):
        return os.path.join(self.tmp, "userdata", self.ACCOUNT, "config", *parts)

    def write_shortcuts(self, *entries):
        os.makedirs(self.user_file(), exist_ok=True)
        with open(self.user_file("shortcuts.vdf"), "wb") as f:
            f.write(shortcuts_vdf(*entries))

    def icon_files(self):
        d = os.path.join(self.tmp, "millennium", "config", "quick-steamgrid", "icons")
        return sorted(os.listdir(d)) if os.path.isdir(d) else []

    def registry(self, appid):
        r = self.fakes.millennium.config.store["icons"]
        return r[str(appid)] if r else None

    def test_shortcut_found_by_appid_with_quotes_stripped(self):
        self.write_shortcuts(
            [kv_int("appid", 111), kv_str("AppName", "Other"), kv_str("Exe", '"C:/other.exe"'), kv_str("icon", "")],
            [kv_int("appid", 3000000000), kv_str("AppName", "Zelda"), kv_str("Exe", '"C:/emu/yuzu.exe"'), kv_str("icon", "C:/my.ico")],
        )
        sc = self.icons.shortcut(self.ACCOUNT, 3000000000)
        self.assertEqual((sc.icon, sc.exe), ("C:/my.ico", "C:/emu/yuzu.exe"))
        self.assertIsNone(self.icons.shortcut(self.ACCOUNT, 5))

    def test_shortcut_icon_keeps_first_original_and_only_latest_file(self):
        self.write_shortcuts([kv_int("appid", 42), kv_str("Exe", '"C:/g.exe"'), kv_str("icon", "C:/my.ico")])
        ico = base64.b64encode(b"\x00\x00\x01\x00fake").decode()
        self.fakes.now = 1000
        first = self.icons.set_shortcut(self.ACCOUNT, 42, ico)
        self.assertTrue(first.ok)
        self.assertTrue(first.path.endswith("42-1000.ico"))
        # Steam now points at our file; a second change must not take it as the original.
        self.write_shortcuts([kv_int("appid", 42), kv_str("Exe", '"C:/g.exe"'), kv_str("icon", first.path)])
        self.fakes.now = 2000
        self.icons.set_shortcut(self.ACCOUNT, 42, ico)
        self.assertEqual(self.icon_files(), ["42-2000.ico"])
        e = self.registry(42)
        self.assertEqual((e.kind, e.orig, e.exe, e.v), ("shortcut", "C:/my.ico", "C:/g.exe", 2000))

    def test_shortcut_reset_restores_original_else_exe(self):
        ico = base64.b64encode(b"x").decode()
        self.write_shortcuts([kv_int("appid", 7), kv_str("Exe", '"C:/g.exe"'), kv_str("icon", "")])
        self.icons.set_shortcut(self.ACCOUNT, 7, ico)
        r = self.icons.reset(self.ACCOUNT, 7)
        self.assertEqual((r.ok, r.restore), (True, "C:/g.exe"))
        self.assertEqual(self.icon_files(), [])
        self.assertIsNone(self.registry(7))

    def test_shortcut_original_that_is_ours_is_not_kept(self):
        self.write_shortcuts([kv_int("appid", 8), kv_str("Exe", "C:/g.exe"), kv_str("icon", "C:/Steam/millennium/config/quick-steamgrid/icons/8-1.ico")])
        self.icons.set_shortcut(self.ACCOUNT, 8, base64.b64encode(b"x").decode())
        self.assertEqual(self.registry(8).orig, "")
        self.assertEqual(self.icons.reset(self.ACCOUNT, 8).restore, "C:/g.exe")

    def test_game_icon_goes_to_grid_and_reset_removes_it(self):
        png = b"\x89PNG\r\n\x1a\nicon"
        self.fakes.now = 5
        r = self.icons.set_game(self.ACCOUNT, 892970, base64.b64encode(png).decode())
        self.assertEqual((r.ok, r.v), (True, 5))
        with open(self.user_file("grid", "892970_icon.png"), "rb") as f:
            self.assertEqual(f.read(), png)
        self.assertEqual(self.registry(892970).kind, "game")
        self.icons.reset(self.ACCOUNT, 892970)
        self.assertFalse(os.path.exists(self.user_file("grid", "892970_icon.png")))
        self.assertIsNone(self.registry(892970))

    def test_game_icon_needs_a_user(self):
        self.assertEqual(self.icons.set_game("../x", 1, "eA==").error, "no_user")
        self.assertEqual(self.icons.set_game("", 1, "eA==").error, "no_user")

    def test_sniff_ico(self):
        self.assertEqual(self.images.sniff(b"\x00\x00\x01\x00\x07\x00"), "image/x-icon")


    # deep mode

    H1, H2, CI = "a" * 40, "b" * 40, "c" * 40

    def steam_file(self, *parts):
        return os.path.join(self.tmp, *parts)

    def write(self, path, data):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)

    def read(self, path):
        with open(path, "rb") as f:
            return f.read()

    def game_with_icon(self, appid=10):
        self.icons.set_game(self.ACCOUNT, appid, base64.b64encode(b"grid").decode())

    def test_deep_places_files_and_reset_gives_originals_back(self):
        cache = self.steam_file("appcache", "librarycache", "10", self.H1 + ".jpg")
        ico = self.steam_file("steam", "games", self.CI + ".ico")
        self.write(cache, b"steam-icon")  # the .ico did not exist before
        self.game_with_icon()
        r = self.icons.deep_apply(10, self.H1, self.CI, base64.b64encode(b"our-png").decode(), base64.b64encode(b"our-ico").decode())
        self.assertEqual((r.ok, r.placed), (True, 2))
        self.assertEqual((self.read(cache), self.read(ico)), (b"our-png", b"our-ico"))
        self.icons.reset(self.ACCOUNT, 10)
        self.assertEqual(self.read(cache), b"steam-icon")
        self.assertFalse(os.path.exists(ico))
        self.assertIsNone(self.registry(10))

    def test_deep_check_rewrites_what_steam_restored(self):
        cache = self.steam_file("appcache", "librarycache", "10", self.H1 + ".jpg")
        self.write(cache, b"steam-icon")
        self.game_with_icon()
        self.icons.deep_apply(10, self.H1, "", base64.b64encode(b"our-png").decode(), "")
        self.write(cache, b"steam-again")
        self.assertEqual(self.icons.deep_check(), 1)
        self.assertEqual(self.read(cache), b"our-png")
        self.assertEqual(self.icons.deep_check(), 0)

    def test_deep_follows_a_new_icon_hash_with_saved_copy(self):
        old = self.steam_file("appcache", "librarycache", "10", self.H1 + ".jpg")
        new = self.steam_file("appcache", "librarycache", "10", self.H2 + ".jpg")
        self.write(old, b"old-steam")
        self.game_with_icon()
        self.icons.deep_apply(10, self.H1, "", base64.b64encode(b"our-png").decode(), "")
        self.write(new, b"new-steam")
        r = self.icons.deep_apply(10, self.H2, "", "", "")
        self.assertEqual(r.placed, 1)
        self.assertEqual((self.read(old), self.read(new)), (b"old-steam", b"our-png"))
        self.assertEqual(self.registry(10).deep.icon_hash, self.H2)

    def test_new_icon_keeps_deep_and_deep_off_keeps_icon(self):
        cache = self.steam_file("appcache", "librarycache", "10", self.H1 + ".jpg")
        self.write(cache, b"steam-icon")
        self.game_with_icon()
        self.icons.deep_apply(10, self.H1, "", base64.b64encode(b"our-png").decode(), "")
        self.game_with_icon()  # another icon chosen
        self.assertIsNotNone(self.registry(10).deep)
        self.icons.deep_off(10)
        self.assertEqual(self.read(cache), b"steam-icon")
        self.assertIsNone(self.registry(10).deep)
        self.assertEqual(self.registry(10).kind, "game")

    def test_deep_needs_a_game_icon_and_real_hashes(self):
        self.assertEqual(self.icons.deep_apply(99, self.H1, "", "eA==", "").error, "no_icon")
        self.game_with_icon(11)
        r = self.icons.deep_apply(11, "../../evil", "x", "eA==", "eA==")
        self.assertEqual((r.ok, r.placed), (True, 0))


if __name__ == "__main__":
    sys.exit(not unittest.main(exit=False).result.wasSuccessful())
