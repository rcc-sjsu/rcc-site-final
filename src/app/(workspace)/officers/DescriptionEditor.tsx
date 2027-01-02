'use client';

import { useMemo } from 'react';
import {
  BlockNoteEditor,
  BlockNoteSchema,
  createHeadingBlockSpec,
  defaultBlockSpecs,
  defaultStyleSpecs,
  filterSuggestionItems,
  insertOrUpdateBlockForSlashMenu,
  type PartialBlock,
} from '@blocknote/core';
import { SuggestionMenuController, useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/shadcn';
import '@blocknote/shadcn/style.css';
import {
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Pilcrow,
  TextQuote,
} from 'lucide-react';
import SlashMenu, { type SlashItem } from './SlashMenu';

/**
 * Only what Markdown can store and the public site renders: no media, tables, toggles, underline or colors. The
 * slash menu and formatting toolbar offer just these, so nothing typed here is lost on save.
 */
const { paragraph, bulletListItem, numberedListItem, checkListItem, quote, codeBlock, divider } = defaultBlockSpecs;
// the public page renders three heading levels and has no toggles
const heading = createHeadingBlockSpec({ levels: [1, 2, 3], allowToggleHeadings: false });
const { bold, italic, strike, code } = defaultStyleSpecs;

const schema = BlockNoteSchema.create({
  blockSpecs: { paragraph, heading, bulletListItem, numberedListItem, checkListItem, quote, codeBlock, divider },
  styleSpecs: { bold, italic, strike, code },
});

type Editor = BlockNoteEditor<typeof schema.blockSchema, typeof schema.inlineContentSchema, typeof schema.styleSchema>;
type Insert = PartialBlock<typeof schema.blockSchema, typeof schema.inlineContentSchema, typeof schema.styleSchema>;

/** The “/” menu: every block the schema has, each with the Markdown that makes it while typing. */
const SLASH_ITEMS: {
  title: string;
  badge: string;
  group: string;
  icon: React.JSX.Element;
  aliases: string[];
  block: Insert;
}[] = [
  {
    title: 'Heading 1',
    badge: '#',
    group: 'Basic',
    icon: <Heading1 />,
    aliases: ['h1', 'title'],
    block: { type: 'heading', props: { level: 1 } },
  },
  {
    title: 'Heading 2',
    badge: '##',
    group: 'Basic',
    icon: <Heading2 />,
    aliases: ['h2', 'subheading'],
    block: { type: 'heading', props: { level: 2 } },
  },
  {
    title: 'Heading 3',
    badge: '###',
    group: 'Basic',
    icon: <Heading3 />,
    aliases: ['h3'],
    block: { type: 'heading', props: { level: 3 } },
  },
  {
    title: 'Text',
    badge: '¶',
    group: 'Basic',
    icon: <Pilcrow />,
    aliases: ['paragraph', 'p', 'plain'],
    block: { type: 'paragraph' },
  },
  {
    title: 'Quote',
    badge: '>',
    group: 'Basic',
    icon: <TextQuote />,
    aliases: ['blockquote', 'citation'],
    block: { type: 'quote' },
  },
  {
    title: 'Code block',
    badge: '```',
    group: 'Basic',
    icon: <Code />,
    aliases: ['code', 'pre', 'snippet'],
    block: { type: 'codeBlock' },
  },
  {
    title: 'Divider',
    badge: '---',
    group: 'Basic',
    icon: <Minus />,
    aliases: ['hr', 'line', 'separator', 'rule'],
    block: { type: 'divider' },
  },
  {
    title: 'Bulleted list',
    badge: '-',
    group: 'Lists',
    icon: <List />,
    aliases: ['ul', 'bullet', 'unordered'],
    block: { type: 'bulletListItem' },
  },
  {
    title: 'Numbered list',
    badge: '1.',
    group: 'Lists',
    icon: <ListOrdered />,
    aliases: ['ol', 'ordered', 'number'],
    block: { type: 'numberedListItem' },
  },
  {
    title: 'To-do list',
    badge: '[]',
    group: 'Lists',
    icon: <ListChecks />,
    aliases: ['todo', 'check', 'checkbox', 'task'],
    block: { type: 'checkListItem' },
  },
];

function slashItems(editor: Editor): SlashItem[] {
  return SLASH_ITEMS.map(({ block, ...item }) => ({
    ...item,
    onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, block),
  }));
}

/**
 * Notion-style block editor for a listing description: type “/” for blocks, select text to format it, drag the
 * handle to reorder. Reads and writes Markdown (older plain-text descriptions open as paragraphs).
 */
export default function DescriptionEditor({
  markdown,
  onChange,
  editable = true,
  placeholder = 'Write a description, or type “/” for headings, lists and more…',
}: {
  markdown: string;
  onChange?: (markdown: string) => void;
  editable?: boolean;
  placeholder?: string;
}) {
  // Parse once, with a throwaway editor, so the content is the editor's starting point rather than an undoable edit.
  const initialContent = useMemo(() => {
    if (!markdown.trim()) return undefined;
    const blocks = BlockNoteEditor.create({ schema }).tryParseMarkdownToBlocks(markdown);
    return blocks.length ? blocks : undefined;
    // the starting content only; later edits come from the editor itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const editor = useCreateBlockNote({
    schema,
    initialContent,
    placeholders: { default: placeholder, emptyDocument: placeholder },
  });

  return (
    <BlockNoteView
      editor={editor}
      editable={editable}
      theme="light"
      onChange={() => onChange?.(editor.blocksToMarkdownLossy(editor.document))}
      className="rcc-description-editor -mx-[54px]"
      slashMenu={false}
    >
      <SuggestionMenuController<(query: string) => Promise<SlashItem[]>>
        triggerCharacter="/"
        getItems={async (query): Promise<SlashItem[]> => filterSuggestionItems(slashItems(editor), query)}
        suggestionMenuComponent={SlashMenu}
      />
    </BlockNoteView>
  );
}
