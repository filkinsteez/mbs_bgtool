import { describe, expect, it } from 'vitest'
import { parseQuery, toQuery } from './state'
import { DEFAULT_TIMELINE_LAYOUT, linkedTimelineLayout, withTimelineLayout } from './timelineLayout'

const QUERY = 'mood=sunset&look=merged&pack=bold&seed=1&format=16x9'

describe('the timeline layout switch', () => {
  it('reads timeline=a or timeline=b from the link, and is A when the link names neither', () => {
    expect(linkedTimelineLayout({ timeline: 'a' })).toBe('a')
    expect(linkedTimelineLayout({ timeline: 'b' })).toBe('b')
    expect(linkedTimelineLayout({ timeline: 'B' })).toBe('b')
    expect(linkedTimelineLayout({ timeline: ['b', 'a'] })).toBe('b')
    expect(linkedTimelineLayout({})).toBeUndefined()
    expect(linkedTimelineLayout({ timeline: 'c' })).toBeUndefined()
    expect(DEFAULT_TIMELINE_LAYOUT).toBe('a')
  })

  it('keeps the layout the link named in the address the tool writes, and adds none when it named none', () => {
    expect(withTimelineLayout(QUERY, 'b')).toBe(`${QUERY}&timeline=b`)
    expect(withTimelineLayout(QUERY, 'a')).toBe(`${QUERY}&timeline=a`)
    expect(withTimelineLayout(QUERY, undefined)).toBe(QUERY)
    expect(withTimelineLayout('', 'b')).toBe('timeline=b')
  })

  it('changes nothing in the picture', () => {
    const plain = parseQuery(new URLSearchParams(QUERY))
    expect(parseQuery(new URLSearchParams(`${QUERY}&timeline=b`))).toEqual(plain)
    expect(toQuery(parseQuery(new URLSearchParams(`${QUERY}&timeline=b`)))).toBe(toQuery(plain))
  })
})
