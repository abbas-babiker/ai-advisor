// The line icons of the page, each drawn as one path on a 14 by 14 grid. They take the colour of the text around them.
const PATHS = {
  plus: 'M7 2v10M2 7h10',
  back: 'M8.5 3L4.5 7l4 4',
  arrow: 'M2 7h10M8 3l4 4-4 4',
  check: 'M2.5 7.5l3 3 6-7',
  request: 'M3 4h8M3 7h8M3 10h5',
  search: 'M6 2.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2M9 9l3 3',
  source: 'M3.5 1.8h5l2 2v8.4h-7zM5.5 6h3M5.5 8.5h3',
  read: 'M1.5 7s2-3.8 5.5-3.8S12.5 7 12.5 7s-2 3.8-5.5 3.8S1.5 7 1.5 7zM7 5.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8',
  profile: 'M2.5 7.5l3 3 6-7',
  note: 'M7 3.5v4M7 10.2v.3',
  review: 'M7 3.5v4M7 10.2v.3',
  trash: 'M2.5 4h9M5.5 4V2.5h3V4M3.5 4l.6 7.5h5.8l.6-7.5M5.8 6.5v3M8.2 6.5v3',
}

export type IconName = keyof typeof PATHS

export default function Icon({ name, size = 14 }: { name: IconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 14 14" fill="none">
      <path d={PATHS[name]} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Logo() {
  return (
    <svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28" fill="none">
      <rect x="1" y="1" width="26" height="26" rx="7" fill="var(--accent)" />
      <path
        d="M8 18.5l4-9 4 9M9.6 15.5h4.8M19.5 9.5v9"
        stroke="#fff"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
