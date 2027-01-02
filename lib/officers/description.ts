/**
 * Listing descriptions are Markdown, written with the dashboard's block editor. Older descriptions are plain
 * text, which is also valid Markdown (paragraphs separated by blank lines), so both render the same way.
 */

/** Longest description the dashboard accepts (Markdown source, including formatting characters). */
export const DESCRIPTION_MAX_LENGTH = 8000;

/** Inline Markdown reduced to its text: links keep their label, emphasis and code marks are dropped. */
function plainInline(text: string) {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<((?:https?|mailto):[^>\s]+)>/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(\*|_)(.+?)\1/g, '$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!~>|])/g, '$1');
}

/**
 * Plain-text paragraphs of a Markdown description, for previews, search snippets and page metadata. Block
 * markers (headings, list bullets, quotes) are removed; each blank-line-separated block becomes one paragraph.
 */
export function descriptionParagraphs(markdown: string): string[] | undefined {
  const paragraphs = markdown
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .split('\n')
        .map((line) =>
          plainInline(
            line
              .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/, '')
              .replace(/^\s*(```.*|---+|\*\*\*+)\s*$/, '')
          ).trim()
        )
        .filter(Boolean)
        .join('\n')
    )
    .filter(Boolean);
  return paragraphs.length > 0 ? paragraphs : undefined;
}
