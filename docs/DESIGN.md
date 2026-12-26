# Design

## Look

- Dark by default for everyone, whatever the device is set to (the owner's choice, 26 December 2026). Light, on warm white, is a choice the visitor makes with the Light / dark button, kept on their device under `saano_theme`. Prints come out light.
- Every page carries `<html lang="en" data-theme="dark">` and the short theme script at the top of the head, so nothing flashes light while it loads. Copy both from a neighbouring page.
- Text on a coloured chart area must be readable in both themes: use `--mix` as the second colour of a tint and `--lo` for the text on it.
- Colours come from the variables at the top of each page (`--bg`, `--panel`, `--ink`, `--dim`, `--line`, `--accent`). Use those, not new hex values, and set both the light and the dark value.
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
