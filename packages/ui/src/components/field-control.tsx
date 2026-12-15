"use client"

import * as React from "react"

type FieldControlContextValue = {
  /** Id used by FieldLabel htmlFor (first claimed control in the Field). */
  id: string
  /** Allocate a unique control id once; first call returns `id`. */
  claimId: () => string
}

const FieldControlContext =
  React.createContext<FieldControlContextValue | null>(null)

export function FieldControlProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const reactId = React.useId()
  const baseId = `field-${reactId.replace(/:/g, "")}`
  const counterRef = React.useRef(0)
  const prevBaseRef = React.useRef(baseId)
  if (prevBaseRef.current !== baseId) {
    prevBaseRef.current = baseId
    counterRef.current = 0
  }

  const value = React.useMemo<FieldControlContextValue>(
    () => ({
      id: baseId,
      claimId: () => {
        const n = counterRef.current
        counterRef.current += 1
        return n === 0 ? baseId : `${baseId}-${n}`
      },
    }),
    [baseId],
  )
  return (
    <FieldControlContext.Provider value={value}>
      {children}
    </FieldControlContext.Provider>
  )
}

export function useFieldControlContext(): FieldControlContextValue | null {
  return React.useContext(FieldControlContext)
}

/**
 * Resolve id/name for a form control. Claims a Field id at most once per
 * component instance so re-renders do not drift away from FieldLabel htmlFor.
 */
export function useFieldControlProps(props: {
  id?: string
  name?: string
}): { id: string; name: string } {
  const field = useFieldControlContext()
  const localId = React.useId()
  const assignedRef = React.useRef<string | null>(null)

  const explicit = props.id?.trim()
  if (explicit) {
    assignedRef.current = explicit
  } else if (assignedRef.current == null) {
    assignedRef.current = field
      ? field.claimId()
      : `ctrl-${localId.replace(/:/g, "")}`
  }

  const id = assignedRef.current
  const name = props.name?.trim() || id
  return { id, name }
}

/** htmlFor for FieldLabel: explicit prop, else Field context base id. */
export function useFieldLabelHtmlFor(
  htmlFor: string | undefined,
): string | undefined {
  const field = useFieldControlContext()
  const trimmed = htmlFor?.trim()
  if (trimmed) return trimmed
  return field?.id
}
