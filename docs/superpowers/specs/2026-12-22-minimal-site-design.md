# Minimal public site

**Why.** The owner wants the public site to feel like [diyadiya.studio](https://www.diyadiya.studio/): one white page, a
hand-lettered name, a few painted objects to click, and a plain grid of works. The paintings supply the colour.

**In scope.** Every page under `src/app/(site)`. **Not in scope.** The studio dashboard, the archive, the database, and
the 3D Gallery Walk's own interior.

## Pages

- **Home** fits one screen. One of Ilse's wire-hung paintings hangs from the top edge and sways. In the middle, "Ilse" in
  charcoal overlaps "Murdock" in engraved script, with a pink "Important message!" that opens a note (Ilse's own words
  and the newsletter form). Bottom left, a painted tree marked "Explore" leads to the works; bottom right, a birch leads
  to About. A thin footer closes the page.
- **Works** is a white grid, four across, with Availability / Medium / Collection filters on the left and the item count,
  sorting and a grid-size switch on the right. Titles are centred typewriter capitals with the price or status under them.
- **All other pages** share the same header, footer, white ground and type.

## Decisions

- Header: house icon, Works, About on the left; Instagram and an envelope on the right. Five items fit on a phone, so
  there is no menu button. Collections, Exhibitions, Gallery Walk and Studio live in the footer.
- Filters are ordinary links, so every view has its own address and works without JavaScript.
- The trees are decoration made for this site. They are never listed or described as Ilse's work.
- Nothing from the reference site is copied: the lettering, icons and illustrations are our own.

## Approaches considered

1. **Restyle the existing Next.js site (chosen).** Keeps the archive connection, enquiry forms and studio.
2. A separate static site. Quicker to draw, but works would have to be kept up to date twice.
3. A page builder. Loses the archive connection.
