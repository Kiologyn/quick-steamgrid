-- The icon Windows shows for an .exe or .dll: the first icon group in its
-- resources, put together as an .ico file with all its sizes. Steam does not
-- send a shortcut's exe icon again after it changed, so the plugin builds it.
--
-- The file is read in small pieces (game exes can be hundreds of MB). Every
-- offset and size is checked, so a broken or unusual file gives nil.

local M = {}

local RT_ICON = 3
local RT_GROUP_ICON = 14
local MAX_ICONS = 64
local MAX_ICON_BYTES = 4 * 1024 * 1024

local function u16(s, i)
    local a, b = s:byte(i, i + 1)
    if not b then return nil end
    return a + b * 256
end

local function u32(s, i)
    local a, b, c, d = s:byte(i, i + 3)
    if not d then return nil end
    return a + b * 256 + c * 65536 + d * 16777216
end

local function le16(n) return string.char(n % 256, math.floor(n / 256) % 256) end
local function le32(n) return le16(n % 65536) .. le16(math.floor(n / 65536)) end

local function reader(f, size)
    return function(offset, n)
        if not offset or offset < 0 or n < 0 or offset + n > size then return nil end
        f:seek("set", offset)
        local s = f:read(n)
        if not s or #s ~= n then return nil end
        return s
    end
end

--- Section table: turns an RVA into a file offset.
local function sections(read, pe)
    local coff = read(pe + 4, 20)
    if not coff then return nil end
    local count, opt_size = u16(coff, 3), u16(coff, 17)
    local opt = pe + 24
    local magic_s = read(opt, 2)
    if not magic_s then return nil end
    local magic = u16(magic_s, 1)
    local dd
    if magic == 0x10b then dd = opt + 96 elseif magic == 0x20b then dd = opt + 112 else return nil end
    local res = read(dd + 16, 8) -- data directory 2: resources
    if not res then return nil end
    local res_rva = u32(res, 1)
    if res_rva == 0 then return nil end
    local list = {}
    local table_s = read(opt + opt_size, count * 40)
    if not table_s then return nil end
    for i = 0, count - 1 do
        local b = i * 40
        list[#list + 1] = {
            va = u32(table_s, b + 13),
            vsize = math.max(u32(table_s, b + 9), u32(table_s, b + 17)),
            raw = u32(table_s, b + 21),
        }
    end
    local function to_offset(rva)
        for _, s in ipairs(list) do
            if rva >= s.va and rva < s.va + s.vsize then return rva - s.va + s.raw end
        end
        return nil
    end
    return to_offset, res_rva
end

--- Entries of one resource directory: { id = number|nil, sub = bool, offset = n }.
local function entries(read, base, dir_offset)
    local head = read(base + dir_offset, 16)
    if not head then return nil end
    local n = u16(head, 13) + u16(head, 15)
    if n > 4096 then return nil end
    local body = read(base + dir_offset + 16, n * 8)
    if not body then return nil end
    local out = {}
    for i = 0, n - 1 do
        local name, data = u32(body, i * 8 + 1), u32(body, i * 8 + 5)
        out[#out + 1] = {
            id = name < 0x80000000 and name or nil,
            sub = data >= 0x80000000,
            offset = data % 0x80000000,
        }
    end
    return out
end

--- The first leaf under an entry (first name, first language): { rva, size }.
local function first_leaf(read, base, entry, depth)
    if depth > 3 then return nil end
    if not entry.sub then
        local leaf = read(base + entry.offset, 8)
        if not leaf then return nil end
        return { rva = u32(leaf, 1), size = u32(leaf, 5) }
    end
    local list = entries(read, base, entry.offset)
    if not list or not list[1] then return nil end
    return first_leaf(read, base, list[1], depth + 1)
end

local function find(list, id)
    for _, e in ipairs(list) do
        if e.id == id then return e end
    end
    return nil
end

--- Bytes of the exe's main icon as an .ico file, or nil.
function M.extract(path)
    if type(path) ~= "string" then return nil end
    path = path:gsub('^%s*"(.-)"%s*$', "%1")
    local lower = path:lower()
    if not (lower:match("%.exe$") or lower:match("%.dll$")) then return nil end
    local f = io.open(path, "rb")
    if not f then return nil end
    local ok, result = pcall(function()
        local size = f:seek("end")
        local read = reader(f, size)
        local dos = read(0, 64)
        if not dos or dos:sub(1, 2) ~= "MZ" then return nil end
        local pe = u32(dos, 61)
        if read(pe, 4) ~= "PE\0\0" then return nil end
        local to_offset, res_rva = sections(read, pe)
        if not to_offset then return nil end
        local base = to_offset(res_rva)
        if not base then return nil end

        local types = entries(read, base, 0)
        if not types then return nil end
        local groups, icons = find(types, RT_GROUP_ICON), find(types, RT_ICON)
        if not groups or not icons or not groups.sub or not icons.sub then return nil end
        local group = first_leaf(read, base, groups, 0)
        local icon_list = entries(read, base, icons.offset)
        if not group or not icon_list then return nil end

        local gdata = read(to_offset(group.rva), group.size)
        if not gdata or #gdata < 6 then return nil end
        local count = u16(gdata, 5)
        if count == 0 or count > MAX_ICONS or #gdata < 6 + count * 14 then return nil end

        local dir, images = {}, {}
        local offset = 6 + count * 16
        for i = 0, count - 1 do
            local e = 6 + i * 14
            local id = u16(gdata, e + 13)
            local entry = find(icon_list, id)
            local leaf = entry and first_leaf(read, base, entry, 1)
            if not leaf or leaf.size == 0 or leaf.size > MAX_ICON_BYTES then return nil end
            local img = read(to_offset(leaf.rva), leaf.size)
            if not img then return nil end
            -- ICONDIRENTRY: the group entry's first 12 bytes, then the size and the file offset.
            dir[#dir + 1] = gdata:sub(e + 1, e + 8) .. le32(#img) .. le32(offset)
            images[#images + 1] = img
            offset = offset + #img
        end
        return le16(0) .. le16(1) .. le16(count) .. table.concat(dir) .. table.concat(images)
    end)
    f:close()
    if ok then return result end
    return nil
end

return M
