# Theme of the phone app and its helper

One page for whoever changes the app: how it looks, how it speaks and what it must never do. The studio's sign-in and code pages follow it too. The rest of the website is described in `DESIGN_SYSTEM.md`.

## The idea

White paper, charcoal lettering, and bottle caps. Ilse puts bottle caps around paintings, so a cap is the app's one shape: the button for a new work, a switch, a day in the painting diary, a day of the week, and the burst when something is finished. If a new part needs a shape, use a cap. If it needs a second one, leave it out.

## Colours

| Name | Value | Use |
|---|---|---|
| Paper | `#FFFFFF` | Background |
| Ink | `#1C1B1A` | Text, lines, main buttons |
| Stone | `#6F6B66` | Second line of text |
| Pink | `#D6009A` | The one thing to press or notice: the add button, today, a chosen day |
| Quiet cap | `#ECE8E2` | A day without a photo, a day that is not chosen |
| Quiet box | `#F6F4F1` | Notices and small forms |
| Signal | `#CC0000` | Something is wrong, or a number is waiting |
| Cap colours | `#1F8FE0` `#D6009A` `#0E9AA7` `#F2B705` `#2F6FD0` `#2E9F57` | Only the rims of days with a photo |

## Letters

Hand-drawn lettering (`font-hand`) for titles, days and what the helper passes on from somebody close. Inter for everything that has to be read or filled in, never below 16 px in a field, because iPhones zoom in otherwise.

## Movement

Something moves when it was pressed, or because the character is alive. Nothing else. With reduced motion the character stands still, photos change without fading, and pages do not glide.

## The three characters

| | Name, unless Ilse gives another | Files |
|---|---|---|
| Blue dolphin | Bluebell | `public/characters/dolphin.*` |
| Baby | Pip | `public/characters/baby.*` |
| Butterfly | Marigold | `public/characters/butterfly.*` |

Made by `scripts/characters`. Names, order and addresses are in `src/lib/app/characters.ts`; how each one moves is in `src/components/phone/helper/moves.ts`. A new character needs a model with the same parts, a small picture, and an entry in both files. A test checks the parts.

## How the helper speaks

- Short sentences, one thought each, words that a child knows.
- Only about what is really there: a name, a day, a painting. Never a number that nobody counted.
- It offers one thing to do, and never scolds. A missed day in the diary stays an empty cap without a word.
- It is glad about finished things and quiet about the rest.
- Fixed lines are in `src/lib/app/helper.ts`. **Personal words are not in the code:** they are written under **Painting → Helper notes** in the studio and kept in its database. This repository can be read by others.

## One rule for new features

If it needs an explanation, make it simpler. A screen has one main button, in ink, and everything else is an outline or a line of text.
