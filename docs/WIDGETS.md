# Writing a Dayflock widget

A widget is a small piece of HTML with its own `<style>` and `<script>`. Save it with the `save_widget` tool and it appears on the person's screen at once, on a pane of glass over a mountain photo.

**First check that you need one.** For a number per day or a yes/no habit, `save_tracker` is quicker and already matches the app. Write a widget when you want your own design or logic: the book being read, a workout with sets, a table of lifts, a countdown, a chart that compares two things.

## The rules

- Everything goes inside `html`. There is no internet: no links to scripts, fonts, images or services. Draw with HTML, CSS, SVG or canvas.
- The frame cannot open popups or use `localStorage`. Use `dayflock.save()`.
- Dayflock draws the title and the glass. Your code fills the space under the title. With `full: true` there is no title and you get the whole pane.
- **It is small and does not scroll.** A medium card gives you about 20rem × 21rem, small 14rem, large 25rem and wide 46rem across. Size things in `rem`, which follows the person's screen.
- Any sounds must be plain noise such as taps or water. Do not play musical instruments or melodies.

## The API

```js
dayflock.onChange((data) => { /* draw */ });   // runs now and after every change
dayflock.log('protein', 30);                   // adds or sets today's value, as the tracker prefers
dayflock.log('weight', 78.4, { day: '2027-01-05', how: 'set' });
dayflock.save({ book: 'Dune', page: 120 });    // your own data, back as data.saved. Up to 50 KB
dayflock.tab('62%');                           // the small label at the top right
```

Never call `log` or `save` inside `onChange`. They cause a change, so it would never stop. Call them from clicks and inputs.

`data` looks like this:

```js
{
  today: '2027-01-05',
  trackers: {                       // built in: water, sleep, pages, steps. Then the person's own
    weight: { name: 'Weight', unit: 'kg', goal: 85, start: 76, keeps: 'latest',
              now: 78.4,            // null if nothing is logged yet
              days: { '2027-01-03': 78.1, '2027-01-05': 78.4 } },
  },
  supplements: { names: ['Vitamin D'], taken: { 'Vitamin D': true } },   // today
  goals: [{ title, area, done }],
  plans: [{ title, date, time, mins, repeat, area, done: ['2027-01-04'] }],   // the next 14 days, and repeats
  saved: null,                      // whatever you last saved, or the `saved` given to save_widget
}
```

A widget can only log to trackers that exist, so make them first with `save_tracker`. Keep numbers with a history in trackers and everything else in `saved`. Then the person can also log them by voice.

## The look

Light text on frosted glass, large thin numbers, round shapes, one accent colour taken from the wallpaper. Use the variables so it stays right when the wallpaper changes:

| Variable | For |
| --- | --- |
| `--accent` | The one bright colour |
| `--ink` | Text on top of `--accent` or white |
| `--white`, `--soft` | Main text, quieter text |
| `--fill`, `--faint`, `--hair` | Backgrounds of controls, outlines, thin lines |

Ready-made classes: `.big` (a huge number: `<p class="big"><b>78</b><span>kg</span></p>`), `.soft` (small quiet text), `.pill` (a button, with `.on`), `.track` (a progress bar: `<div class="track"><i style="width:40%"></i></div>`). The body is a column, so `margin-top: auto` pushes something to the bottom.

Keep it to one idea per card, text at 1.2rem or larger, no box inside the box, and something sensible to see before there is any data. Put text on the page with `textContent`, because titles can contain any characters.

## Example: the book being read

Size `medium`, name `Now reading`, `saved: { "book": "Atomic Habits", "page": 96, "of": 320 }`.

```html
<style>
  h3 { font-size: 2rem; font-weight: 500; line-height: 1.15; margin-top: .4rem; }
  .shelf { flex: 1; display: flex; align-items: flex-end; gap: .35rem; margin: 1.2rem 0; min-height: 0; }
  .shelf i { flex: 1; border-radius: .4rem; background: var(--fill); transition: background .3s; }
  .shelf i.on { background: var(--accent); }
  .row { display: flex; gap: .6rem; align-items: center; } .row .soft { flex: 1; }
</style>
<h3 id="book"></h3>
<div class="shelf" id="shelf"></div>
<div class="row"><span class="soft" id="left"></span><button class="pill" data-n="5">+5</button><button class="pill" data-n="20">+20</button></div>
<script>
  const $ = (id) => document.getElementById(id);
  const bars = Array.from({ length: 24 }, (_, i) => {
    const bar = document.createElement('i');
    bar.style.height = `${62 + 38 * Math.abs(Math.sin(i * 1.7))}%`;
    return $('shelf').appendChild(bar);
  });
  let now = { book: 'Tell your AI what you are reading', page: 0, of: 1 };
  dayflock.onChange(({ saved }) => {
    if (saved) now = saved;
    const part = Math.min(1, now.page / now.of);
    $('book').textContent = now.book;
    bars.forEach((bar, i) => bar.classList.toggle('on', i < part * bars.length));
    $('left').textContent = `page ${now.page} of ${now.of}`;
    dayflock.tab(`${Math.round(part * 100)}%`);
  });
  document.querySelectorAll('.pill').forEach((b) => b.addEventListener('click', () => {
    const page = Math.min(now.of, now.page + Number(b.dataset.n));
    dayflock.log('pages', page - now.page);
    dayflock.save({ ...now, page });
  }));
</script>
```

## Before you say it is done

1. Read the `errors` in the answer from `save_widget`. Fix them and save again.
2. Call `see_screen` with the widget's id. Look for cut-off text, overlaps and empty space.
3. Call `get_widget` to read the code back when the person wants a change, then save the whole new `html`.
