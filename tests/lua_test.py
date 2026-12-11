"""Backend tests on LuaJIT (lupa) with Millennium's modules replaced by small fakes.

Run: python tests/lua_test.py
"""

import base64
import json
import os
import struct
import sys
import tempfile
import unittest

from lupa.luajit21 import LuaRuntime, lua_type  # Millennium runs LuaJIT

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


def tiny_pe(icons, group_ids=None):
    """A minimal PE32 file with an icon group (RT_GROUP_ICON 14) over `icons` (RT_ICON 3).

    `icons` maps an icon id to its bytes; `group_ids` lists the ids the group names.
    """
    group_ids = group_ids if group_ids is not None else list(icons)
    va, raw = 0x1000, 0x200

    def directory(entries):
        # entries: (id, offset, is_subdir)
        out = struct.pack("<IIHHHH", 0, 0, 0, 0, 0, len(entries))
        for i, off, sub in entries:
            out += struct.pack("<II", i, off | (0x80000000 if sub else 0))
        return out

    group = struct.pack("<HHH", 0, 1, len(group_ids))
    for n, i in enumerate(group_ids):
        size = len(icons.get(i, b""))
        group += struct.pack("<BBBBHHIH", 16 + n, 16 + n, 0, 0, 1, 32, size, i)
    blobs = [(("icon", i), data) for i, data in icons.items()] + [(("group", 1), group)]

    # Layout: root, two type dirs, name dirs, language dirs, leaves, data.
    root_size = 16 + 2 * 8
    type_icon_size = 16 + len(icons) * 8
    type_group_size = 16 + 8
    lang_size = 16 + 8
    leaf_size = 16
    off = root_size
    type_icon_off = off
    off += type_icon_size
    type_group_off = off
    off += type_group_size
    lang_offs = {}
    for key, _ in blobs:
        lang_offs[key] = off
        off += lang_size
    leaf_offs = {}
    for key, _ in blobs:
        leaf_offs[key] = off
        off += leaf_size
    data_offs = {}
    for key, data in blobs:
        data_offs[key] = off
        off += len(data) + (-len(data) % 4)

    rsrc = directory([(3, type_icon_off, True), (14, type_group_off, True)])
    rsrc += directory([(i, lang_offs[("icon", i)], True) for i in icons])
    rsrc += directory([(1, lang_offs[("group", 1)], True)])
    for key, _ in blobs:
        rsrc += directory([(1033, leaf_offs[key], False)])
    for key, data in blobs:
        rsrc += struct.pack("<IIII", va + data_offs[key], len(data), 0, 0)
    for key, data in blobs:
        rsrc += data + b"\0" * (-len(data) % 4)

    dos = b"MZ" + b"\0" * 58 + struct.pack("<I", 64)
    coff = struct.pack("<HHIIIHH", 0x14C, 1, 0, 0, 0, 224, 0x102)
    opt = bytearray(224)
    struct.pack_into("<H", opt, 0, 0x10B)
    struct.pack_into("<II", opt, 96 + 16, va, len(rsrc))
    section = b".rsrc\0\0\0" + struct.pack("<IIIIIIHHI", len(rsrc), va, len(rsrc), raw, 0, 0, 0, 0, 0x40000040)
    head = dos + b"PE\0\0" + coff + bytes(opt) + section
    return head + b"\0" * (raw - len(head)) + rsrc


def ico_images(data):
    """Checks an .ico file's layout and returns its images."""
    reserved, kind, count = struct.unpack_from("<HHH", data, 0)
    assert (reserved, kind) == (0, 1) and count > 0
    images = []
    for n in range(count):
        size, offset = struct.unpack_from("<II", data, 6 + n * 16 + 8)
        assert offset + size <= len(data)
        images.append(data[offset:offset + size])
    return images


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
        second = self.icons.set_shortcut(self.ACCOUNT, 42, ico)
        # The file shortcuts.vdf still points at stays until Steam saves the new path.
        self.assertEqual(self.icon_files(), ["42-1000.ico", "42-2000.ico"])
        e = self.registry(42)
        self.assertEqual((e.kind, e.orig, e.exe, e.v), ("shortcut", "C:/my.ico", "C:/g.exe", 2000))
        listed = self.icons.shortcut_icons(self.ACCOUNT)["42"]
        self.assertEqual((listed.path, listed.pointed), (second.path, False))
        self.write_shortcuts([kv_int("appid", 42), kv_str("Exe", '"C:/g.exe"'), kv_str("icon", second.path)])
        self.assertTrue(self.icons.shortcut_icons(self.ACCOUNT)["42"].pointed)
        self.fakes.now = 3000
        self.icons.set_shortcut(self.ACCOUNT, 42, ico)
        self.assertEqual(self.icon_files(), ["42-2000.ico", "42-3000.ico"])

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

    # exeicon.lua

    def extract(self, path):
        """Runs exeicon.extract and returns its bytes (None when it gives nil)."""
        out = os.path.join(self.tmp, "out.ico").replace("\\", "/")
        if os.path.exists(out):
            os.remove(out)
        self.lua.execute(
            "local p, out = ...; local b = require('exeicon').extract(p)"
            " if b then local f = io.open(out, 'wb'); f:write(b); f:close() end",
            path, out,
        )
        if not os.path.exists(out):
            return None
        with open(out, "rb") as f:
            return f.read()

    def write_file(self, name, data):
        path = os.path.join(self.tmp, name).replace("\\", "/")
        with open(path, "wb") as f:
            f.write(data)
        return path

    def test_exe_icon_group_becomes_ico_in_group_order(self):
        icons = {5: b"\x89PNG\r\n\x1a\nbig", 2: struct.pack("<I", 40) + b"small-bmp"}
        exe = self.write_file("game.exe", tiny_pe(icons, group_ids=[5, 2]))
        ico = self.extract(exe)
        self.assertEqual(ico_images(ico), [icons[5], icons[2]])
        # The entry keeps the group's width and height.
        self.assertEqual(ico[6:8], bytes([16, 16]))

    def test_exe_icon_quoted_path(self):
        exe = self.write_file("q.exe", tiny_pe({1: b"\x89PNGx"}))
        self.assertEqual(ico_images(self.extract('"' + exe + '"')), [b"\x89PNGx"])

    def test_exe_icon_nil_for_broken_or_other_files(self):
        good = tiny_pe({1: b"\x89PNGx"})
        self.assertIsNone(self.extract(self.write_file("text.exe", b"not a program")))
        self.assertIsNone(self.extract(self.write_file("cut.exe", good[:300])))
        self.assertIsNone(self.extract(self.write_file("missing.exe", tiny_pe({1: b"x"}, group_ids=[9]))))
        self.assertIsNone(self.extract(self.write_file("game.bat", good)))
        self.assertIsNone(self.extract(os.path.join(self.tmp, "none.exe").replace("\\", "/")))

    @unittest.skipUnless(os.path.exists("C:/Windows/regedit.exe"), "needs Windows")
    def test_exe_icon_from_real_windows_programs(self):
        for exe in ("C:/Windows/regedit.exe", "C:/Windows/explorer.exe"):
            images = ico_images(self.extract(exe))
            for img in images:
                self.assertTrue(img.startswith(b"\x89PNG") or struct.unpack_from("<I", img)[0] == 40, exe)

    def test_shortcut_reset_sends_the_exe_icon(self):
        exe = self.write_file("g.exe", tiny_pe({1: b"\x89PNGx"}))
        self.write_shortcuts([kv_int("appid", 9), kv_str("Exe", '"' + exe + '"'), kv_str("icon", "")])
        self.icons.set_shortcut(self.ACCOUNT, 9, base64.b64encode(b"x").decode())
        r = self.icons.reset(self.ACCOUNT, 9)
        self.assertEqual(r.restore, exe)
        self.assertEqual(ico_images(base64.b64decode(r.ico)), [b"\x89PNGx"])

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


    # real JSON for modules that store files

    def lua_to_py(self, v):
        if lua_type(v) != "table":
            return v
        keys = list(v.keys())
        if keys and all(isinstance(k, int) for k in keys) and sorted(keys) == list(range(1, len(keys) + 1)):
            return [self.lua_to_py(v[k]) for k in sorted(keys)]
        return {str(k): self.lua_to_py(v[k]) for k in keys}

    def py_to_lua(self, v):
        if isinstance(v, dict):
            return self.lua.table_from({k: self.py_to_lua(x) for k, x in v.items()})
        if isinstance(v, list):
            return self.lua.table_from([self.py_to_lua(x) for x in v])
        return v

    def real_json(self):
        self.fakes.json.encode = lambda t: json.dumps(self.lua_to_py(t))
        self.fakes.json.decode = lambda text: self.py_to_lua(json.loads(text))

    # originals.lua

    def test_store_item_assets_prefer_2x(self):
        orig = self.lua.eval("require('originals')")
        self.real_json()
        item = self.py_to_lua({"assets": {
            "asset_url_format": "steam/apps/620/${FILENAME}?t=1",
            "library_capsule": "a/library_capsule.jpg", "library_capsule_2x": "a/library_capsule_2x.jpg",
            "header": "b/header.jpg", "library_hero": "c/library_hero.jpg",
            "community_icon": "f" * 40,
        }})
        a = orig.parse_store_item(item)
        cdn = "https://shared.steamstatic.com/store_item_assets/steam/apps/620/"
        self.assertEqual(a.capsule, cdn + "a/library_capsule_2x.jpg?t=1")
        self.assertEqual(a.header, cdn + "b/header.jpg?t=1")
        self.assertEqual(a.hero, cdn + "c/library_hero.jpg?t=1")
        self.assertEqual(a.icon_hash, "f" * 40)
        self.assertIsNone(orig.parse_store_item(self.py_to_lua({"id": 1})))

    def test_logo_position_from_sgdb(self):
        orig = self.lua.eval("require('originals')")
        self.real_json()
        p = orig.logo_position('{"pinned_position":"BottomLeft","width_pct":"35.5","height_pct":"88"}')
        self.assertEqual((p.pinnedPosition, p.nWidthPct, p.nHeightPct), ("BottomLeft", 35.5, 88))
        self.assertIsNone(orig.logo_position("nonsense"))

    def test_gog_drops_images_that_repeat_the_cover(self):
        orig = self.lua.eval("require('originals')")
        fmt = lambda h: {"url_format": "https://images.gog.com/" + h + "{formatter}.{ext}?namespace=gamesdb"}
        g = orig.parse_gog(self.py_to_lua({"game": {
            "vertical_cover": fmt("cover"), "background": fmt("bg"), "horizontal_artwork": fmt("bg"),
            "logo": fmt("cover"), "square_icon": fmt("icon"),
        }}))
        self.assertEqual(g.capsule, "https://images.gog.com/cover.jpg?namespace=gamesdb")
        self.assertEqual(g.hero, "https://images.gog.com/bg.jpg?namespace=gamesdb")
        self.assertIsNone(g.header)
        self.assertIsNone(g.logo)
        self.assertEqual(g.icon, "https://images.gog.com/icon.png?namespace=gamesdb")

    # sgdb.lua: counting

    def count(self, *pages, total, limit=50):
        rows = [self.py_to_lua({"ok": True, "body": {"data": p, "total": total, "limit": limit}}) for p in pages]
        asked = []

        def fetch(page):
            asked.append(page)
            return rows[page]

        r = self.lua.eval("require('sgdb')").count(fetch)
        return r.ok, r.available, r.removed, len(asked)

    def test_count_ignores_a_total_that_counts_ico_sizes(self):
        images = [{"id": n, "url": "https://x/%d.ico" % n, "lock": False} for n in range(10)]
        self.assertEqual(self.count(images, total=39), (True, 10, 0, 1))
        # The total may even promise pages that are empty.
        self.assertEqual(self.count(images, [], total=151), (True, 10, 0, 2))

    def test_count_tells_removed_images_apart(self):
        ok = {"id": 1, "url": "https://x/1.png", "lock": False}
        locked = {"id": 2, "url": "https://x/2.png", "lock": True}
        gone = {"id": 3, "url": "https://x/3.png?", "lock": True}
        self.assertEqual(self.count([ok, gone], [locked, gone], total=4, limit=2), (True, 2, 2, 2))

    # history.lua

    def test_history_backs_up_and_takes_back(self):
        self.real_json()
        hist = self.lua.eval("require('history')")
        self.write(self.user_file("grid", "620p.jpg"), b"old-cover")
        a = hist.backup(self.ACCOUNT, 620, 0, "")
        b = hist.backup(self.ACCOUNT, 620, 1, "run1")  # no hero before
        self.assertTrue(a.ok and b.ok)
        entries = hist.list(620, "")
        self.assertEqual([entries[1].type, entries[2].type], [1, 0])  # newest first
        self.assertEqual(len(hist.list(620, "run1")), 1)
        t = hist.take(a.id)
        self.assertEqual(t.entry.ext, "jpg")
        self.assertEqual(self.read(t.entry.path), b"old-cover")
        self.assertIsNone(hist.take(b.id).entry.path)
        self.assertEqual(len(hist.list(0, "")), 0)

    def test_history_keeps_a_limit(self):
        self.real_json()
        hist = self.lua.eval("require('history')")
        hist.LIMIT = 3
        for i in range(5):
            self.fakes.now = i
            hist.backup(self.ACCOUNT, i, 0, "")
        self.assertEqual([e.appid for e in hist.list(0, "").values()], [4, 3, 2])

    # data.lua

    def test_artwork_file_names(self):
        data = self.lua.eval("require('data')")
        for name in ("620p.png", "620_hero.jpg", "620_logo.png", "620.jpg", "620.json", "620_icon.png"):
            self.assertTrue(data.is_artwork_file(name), name)
        for name in ("desktop.ini", "620p.png.tmp", "abc.png"):
            self.assertFalse(data.is_artwork_file(name), name)

    def test_export_then_import(self):
        self.real_json()
        data = self.lua.eval("require('data')")
        self.write(self.user_file("grid", "620p.png"), b"cover")
        self.write(self.user_file("grid", "notes.txt"), b"no")
        self.fakes.millennium.config.store["games"] = self.py_to_lua({"620": {"id": 1, "name": "Portal 2"}})
        e = data.export(self.ACCOUNT)
        self.assertEqual((e.ok, e.files), (True, 1))
        self.assertEqual(list(data.exports().values()), [e.name])
        os.remove(self.user_file("grid", "620p.png"))
        self.fakes.millennium.config.store["games"] = self.py_to_lua({"10": {"id": 2, "name": "X"}})
        r = data["import"](self.ACCOUNT, e.name)  # "import" is a Python keyword
        self.assertEqual((r.ok, r.files), (True, 1))
        self.assertEqual(self.read(self.user_file("grid", "620p.png")), b"cover")
        games = self.lua_to_py(self.fakes.millennium.config.store["games"])
        self.assertEqual(sorted(games), ["10", "620"])
        self.assertEqual(data["import"](self.ACCOUNT, "../evil").error, "bad_value")


if __name__ == "__main__":
    sys.exit(not unittest.main(exit=False).result.wasSuccessful())
