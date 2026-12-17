import { createTheme, type MantineColorsTuple } from '@mantine/core'

// Escala del vino de la marca (índice 7 = --accent)
const vino: MantineColorsTuple = [
  '#fbf1f2', '#f6e9eb', '#e8c8cd', '#d79ea7', '#c47483', '#b04f61', '#9c3446', '#8c1d2b', '#741523', '#5c0f1b',
]
const tinta: MantineColorsTuple = [
  '#f4f6f8', '#ebedee', '#d9dbdd', '#c4c6c8', '#9a9c9e', '#6b6b6b', '#5d5f60', '#3b3d3e', '#1d1f20', '#131416',
]

export const theme = createTheme({
  fontFamily: "'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif",
  fontFamilyMonospace: "'IBM Plex Mono', ui-monospace, monospace", // taste-skill-ignore: claves literales
  headings: { fontFamily: "'IBM Plex Sans', system-ui, sans-serif", fontWeight: '600' },
  colors: { vino, tinta },
  primaryColor: 'tinta',
  primaryShade: { light: 8, dark: 5 },
  black: '#131416',
  defaultRadius: 6,
  cursorType: 'pointer',
  fontSizes: { xs: '12px', sm: '14px', md: '14px', lg: '16px', xl: '18px' },
  components: {
    Input: { defaultProps: { size: 'md' }, styles: { input: { borderColor: 'var(--control)' } } },
    InputWrapper: { styles: { label: { fontWeight: 500, marginBottom: 8 }, description: { color: 'var(--muted)' } } },
    TextInput: { defaultProps: { size: 'md' } },
    Select: { defaultProps: { size: 'md', allowDeselect: false, comboboxProps: { shadow: 'md' } } },
    Switch: { defaultProps: { size: 'sm', withThumbIndicator: false } },
    Tooltip: { defaultProps: { color: 'dark' } },
    Drawer: {
      defaultProps: { overlayProps: { backgroundOpacity: 0.18 } },
      styles: { content: { borderLeft: '1px solid var(--border)', boxShadow: 'none' }, title: { fontSize: 18, fontWeight: 600 } },
    },
    Modal: {
      defaultProps: { overlayProps: { backgroundOpacity: 0.18 }, radius: 12 },
      styles: { content: { border: '1px solid var(--border)', boxShadow: 'none' }, title: { fontSize: 18, fontWeight: 600 } },
    },
    Menu: { defaultProps: { shadow: 'md', radius: 8 } },
  },
})
