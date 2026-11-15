---
tags: [guide, markdown]
aliases: [Formatting]
---

# Markdown

A short tour of the formatting Mindspace renders. It follows Obsidian's Markdown: CommonMark, GitHub tables and tasks, plus wikilinks, callouts, and a few extras.

## Callouts

> [!note] A note
> Notes stay in the vault. [[Welcome]] links back here.

> [!tip] Fold me
> Click the title. The fold is only for this view.

> [!warning]- Packed away
> This one starts collapsed.

> [!quote] From the vault
> A link can point at a heading: [[Markdown#Math|jump to the math]].

## Tasks and a table

- [ ] Open the graph
- [x] Read this note

| View | What it shows |
| --- | --- |
| Reading | The rendered note |
| Live preview | The same note while you type |
| Canvas | Cards, groups, and arrows |
| Graph | Notes and wikilinks |
| Mind map | Headings and lists |

## Highlights, strike, and a comment

This is ==highlighted== and this is ~~struck~~. %% a comment that reading view hides %%

## Math

Inline math sits in a sentence, $E = mc^2$, and a block stands alone.

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$

## A diagram

```mermaid
graph LR
  Welcome --> Markdown
  Markdown --> Links
  Welcome --> Canvas
```

## Code

```ts
export function hello(name: string): string {
  return `Hello, ${name}`;
}
```

## A footnote

Wikilinks resolve by note name.[^1]

[^1]: The shortest matching path wins. [[Links]] is one hop away.

## An embed

![[Links]]
