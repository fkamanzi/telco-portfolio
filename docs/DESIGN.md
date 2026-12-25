# Design

## Look

- Light by default for everyone, on warm white. Dark is a choice the visitor makes, kept on their device under `saano_theme`.
- Colours come from the variables at the top of each page (`--bg`, `--panel`, `--ink`, `--dim`, `--line`, `--accent`). Use those, not new hex values, and set both the light and the dark value.
- The palette is Rwanda's flag: blue `#00A1DE`, yellow `#FAD201`, green `#20603D`, with darker blues and golds for text. Colours only: never the flag itself, its sun, or its stripe order. Red is kept for faults.
- `/wall.js` draws a moving imigongo wall behind every page, a different one for each address, and lays it flat under text. `/theme.css` loads last and holds the openings and main buttons. A new page needs both. `data-wall="flat"` keeps the wall flat under an element.
- Text is Archivo; labels and figures use the `--mono` stack.
- Each tool and each subject page has its own layout and accent. Don't turn them into one template, and don't copy a neighbour's layout for a new page.

## Behaviour

- One main action per screen. On a tool page it is the sample first, then the visitor's own file.
- It must work at 360 px wide with no sideways scrolling. Wide tables scroll inside their own box.
- Buttons are at least 44 px high, everything works from the keyboard, and state is never shown by colour alone.
- Motion is decoration. It stops for visitors who ask for reduced motion, and the page makes sense without it.
- Season pictures switch themselves off after 6 January 2027, Kigali time. Test both sides of that date if you touch them.

## Words

- Plain and specific. Say what it does, on what, in how long, for how much.
- No hype, no slogans, no filler, and no claim repeated further down the page.
- Technical terms are welcome when the reader uses them; spell out anything they may not.
- An error says what is wrong with the file and what to do next.
