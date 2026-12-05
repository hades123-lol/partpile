import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TableOfContents, TextRun } from 'docx'
import { safeDraftLink } from './ui'
import type { Revision } from './data'

export type SubmissionOptions = { school: string; authors: string; course: string; date: string; references: string[] }

export function exportWord(title: string, chapters: { name: string; draft: Revision }[], options?: SubmissionOptions) {
  const references = options?.references.map(text => new Paragraph({
    text, indent: { left: 360, hanging: 360 }, spacing: { after: 160 },
  })) ?? []
  const referencesChapter = chapters.findIndex(chapter => /^references$/i.test(chapter.name.trim()))
  const document = new Document({
    title,
    features: { updateFields: Boolean(options) },
    sections: [{
      children: [
        new Paragraph({ text: title, heading: HeadingLevel.TITLE, alignment: options ? AlignmentType.CENTER : undefined }),
        ...(options ? [
          ...[options.school, options.authors, options.course, options.date].filter(Boolean).map(text => new Paragraph({ text, alignment: AlignmentType.CENTER })),
          new Paragraph({ children: [new TextRun({ text: 'Table of contents', bold: true, size: 28 })], pageBreakBefore: true }),
          new TableOfContents('Table of contents', { hyperlink: true, headingStyleRange: '1-2' }),
        ] : []),
        ...chapters.flatMap(({ name, draft }, index) => [
          new Paragraph({ text: name, heading: HeadingLevel.HEADING_1, pageBreakBefore: Boolean(options && index === 0) }),
          ...draft.text.split('\n').filter(Boolean).map(line => new Paragraph({ children: [new TextRun(line)] })),
          ...[safeDraftLink(draft.link), draft.pdf && 'PDF attachment in Partpile: ' + draft.pdf.name]
            .filter((line): line is string => Boolean(line)).map(line => new Paragraph({ text: line })),
          ...(index === referencesChapter ? references : []),
        ]),
        ...(referencesChapter < 0 && references.length ? [
          new Paragraph({ text: 'References', heading: HeadingLevel.HEADING_1, pageBreakBefore: true }),
          ...references,
        ] : []),
      ],
    }],
  })
  return Packer.toBlob(document)
}
