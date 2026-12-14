import React from 'react'

export function WolofPhrase({
  children,
  className = '',
}: {
  readonly children: React.ReactNode
  readonly className?: string
}) {
  return (
    <span lang="wo" className={`italic ${className}`}>
      {children}
    </span>
  )
}
