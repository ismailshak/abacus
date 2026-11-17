-- Dump a Neovim colorscheme's resolved highlight groups as JSON, for turning
-- into an abacus theme. Runs with your real config, so custom overrides (e.g.
-- a ColorScheme autocmd) are included.
--
--   nvim --headless -c 'lua COLORSCHEME="iceberg"; BACKGROUND="dark"' \
--     -c 'luafile scripts/nvim-highlights.lua' > iceberg-dark.json
--
-- Prints { colorscheme, background, groups: { Name = { fg, bg, sp, bold, ... } } }
-- with links followed and colours as #rrggbb, then quits.

local scheme = rawget(_G, "COLORSCHEME") or vim.g.colors_name
local background = rawget(_G, "BACKGROUND") or vim.o.background

vim.o.background = background
vim.cmd.colorscheme(scheme)

local groups = {
	"Normal", "NormalFloat", "NormalNC", "FloatBorder", "FloatTitle",
	"Comment", "NonText", "LineNr", "CursorLine", "CursorLineNr", "ColorColumn",
	"Visual", "Search", "CurSearch", "IncSearch", "MatchParen",
	"StatusLine", "StatusLineNC", "TabLine", "TabLineFill", "TabLineSel",
	"VertSplit", "WinSeparator", "Pmenu", "PmenuSel", "PmenuSbar", "PmenuThumb",
	"Title", "Directory", "Question", "MoreMsg", "WarningMsg", "ErrorMsg",
	"Constant", "String", "Function", "Identifier", "Statement", "Keyword",
	"Type", "Special", "PreProc", "Todo",
	"DiagnosticError", "DiagnosticWarn", "DiagnosticInfo", "DiagnosticHint", "DiagnosticOk",
	"DiffAdd", "DiffChange", "DiffDelete", "DiffText",
	"Folded", "SignColumn", "SpecialKey", "Whitespace", "EndOfBuffer",
}

local function hex(n)
	return n and string.format("#%06x", n) or nil
end

local out = { colorscheme = scheme, background = vim.o.background, groups = {} }
for _, name in ipairs(groups) do
	local ok, hl = pcall(vim.api.nvim_get_hl, 0, { name = name, link = false })
	if ok and next(hl) then
		local entry = {}
		for k, v in pairs(hl) do
			if k == "fg" or k == "bg" or k == "sp" then
				entry[k] = hex(v)
			elseif type(v) == "boolean" then
				entry[k] = v
			end
		end
		out.groups[name] = entry
	end
end

io.stdout:write(vim.json.encode(out), "\n")
vim.cmd("qa!")
