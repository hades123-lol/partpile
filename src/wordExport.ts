import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'
import { safeDraftLink } from './ui'
import type { Revision } from './data'

export function exportWord(title: string, chapters: { name: string; draft: Revision }[]) {
  const document = new Document({
    title,
    sections: [{
      children: [
        new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
        ...chapters.flatMap(({ name, draft }) => [
          new Paragraph({ text: name, heading: HeadingLevel.HEADING_1 }),
          ...draft.text.split('\n').filter(Boolean).map(line => new Paragraph({ children: [new TextRun(line)] })),
          ...[safeDraftLink(draft.link), draft.pdf && 'PDF attachment in Partpile: ' + draft.pdf.name]
            .filter((line): line is string => Boolean(line)).map(line => new Paragraph({ text: line })),
        ]),
      ],
    }],
  })
  return Packer.toBlob(document)
}
