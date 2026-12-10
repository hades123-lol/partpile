import { readLocal, writeLocal } from './Settings'

export type LocalDraft = { doc: string; text: string; at: number }
export const draftKey = (uid: string, project: string, part: string) => ['partpile-draft', uid, project, part].join(':')
export const readDraft = (uid: string, project: string, part: string) => {
  const value = readLocal<LocalDraft | { text: string; link?: string } | null>(draftKey(uid, project, part), null)
  if (!value) return null
  return { doc: 'doc' in value ? value.doc : '', text: value.text ?? '', at: 'at' in value ? value.at : 0 } as LocalDraft
}
export const writeDraft = (uid: string, project: string, part: string, draft: LocalDraft | null) => writeLocal(draftKey(uid, project, part), draft)
