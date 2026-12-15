import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react'
import { cn } from '../../../lib/utils'
import { Input } from '../../ui/input'

const BUILT_IN_FONTS = [
  { value: 'system', label: 'System' },
  { value: 'arial', label: 'Arial' },
  { value: 'georgia', label: 'Georgia' },
  { value: 'courier', label: 'Courier New' },
]

const searchKey = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()
const builtInNames = new Set(BUILT_IN_FONTS.map(({ label }) => label.toLocaleLowerCase()))

let fontFamilies: Promise<string[]> | undefined
const loadFontFamilies = () => fontFamilies ??= window.electronAPI.getFontFamilies().catch(() => []).then((families) => {
  if (!families.length) fontFamilies = undefined
  return families
})

export function TextFontPicker({ value, onChange }: { value: string; onChange: (fontFamily: string) => void }) {
  const listId = useId()
  const [families, setFamilies] = useState<string[] | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [highlighted, setHighlighted] = useState(-1)

  const options = useMemo(() => [
    ...BUILT_IN_FONTS,
    ...(families ?? []).filter((family) => !builtInNames.has(family.toLocaleLowerCase()))
      .map((family) => ({ value: family, label: family })),
  ], [families])
  const search = searchKey(query.trim())
  const matches = options.filter(({ label }) => searchKey(label).includes(search))
  const selectedName = BUILT_IN_FONTS.find((option) => option.value === value)?.label ?? value
  const activeId = open && matches[highlighted] ? `${listId}-${highlighted}` : undefined

  useEffect(() => {
    if (!open || families !== null) return
    let mounted = true
    void loadFontFamilies().then((next) => {
      if (mounted) setFamilies(next)
    })
    return () => { mounted = false }
  }, [open, families])

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  const close = () => {
    setOpen(false)
    setQuery('')
    setHighlighted(-1)
  }
  const select = (family: string) => {
    onChange(family)
    close()
  }
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault()
        setOpen(true)
        const step = event.key === 'ArrowDown' ? 1 : -1
        setHighlighted((index) => Math.max(0, Math.min(matches.length - 1, index + step)))
        break
      }
      case 'Enter':
        if (!open || !matches[Math.max(0, highlighted)]) break
        event.preventDefault()
        select(matches[Math.max(0, highlighted)].value)
        break
      case 'Escape':
        if (!open) break
        event.preventDefault()
        event.stopPropagation()
        close()
        break
    }
  }

  return (
    <div className="relative min-w-0">
      <Input
        label="Font"
        aria-label="Font"
        className="h-9"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={activeId}
        autoComplete="off"
        spellCheck={false}
        placeholder="Search fonts"
        value={open ? query : selectedName}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onChange={(event) => {
          setQuery(event.target.value)
          setHighlighted(-1)
          setOpen(true)
        }}
        onKeyDown={handleKeyDown}
      />
      {open && (
        <div className="absolute z-20 mt-1 w-[calc(200%+0.75rem)] overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md">
          <ul id={listId} role="listbox" aria-label="Fonts" className="max-h-52 overflow-y-auto p-1">
            {matches.map((option, index) => (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                className={cn(
                  'cursor-pointer rounded-sm px-2 py-1.5 text-sm hover:bg-accent',
                  index === highlighted && 'bg-accent',
                  option.value === value && 'font-semibold',
                )}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select(option.value)}
              >
                {option.label}
              </li>
            ))}
          </ul>
          {families === null && <p role="status" className="px-3 pb-2 text-xs text-muted-foreground">Loading installed fonts…</p>}
          {families?.length === 0 && <p role="status" className="px-3 pb-2 text-xs text-muted-foreground">Installed fonts unavailable</p>}
          {Boolean(families?.length) && matches.length === 0 && (
            <p role="status" className="px-3 pb-2 text-xs text-muted-foreground">No matching fonts</p>
          )}
        </div>
      )}
    </div>
  )
}
