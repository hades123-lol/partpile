import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth } from 'firebase/auth'
import {
  collection, connectFirestoreEmulator, doc, getDoc, getFirestore, onSnapshot, orderBy, query,
  runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch, type DocumentData, type Timestamp,
} from 'firebase/firestore'

const env = import.meta.env
const emulator = env.DEV && env.VITE_USE_FIREBASE_EMULATOR === 'true'
const options = emulator
  ? { apiKey: 'demo-key', authDomain: 'demo-partpile.firebaseapp.com', projectId: 'demo-partpile', appId: 'demo-partpile' }
  : {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    }
const app = Object.values(options).every(Boolean) ? initializeApp(options) : null
export const auth = app ? getAuth(app) : null
const database = app ? getFirestore(app) : null
if (emulator && auth && database) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(database, '127.0.0.1', 8080)
}

function db() {
  if (!database) throw new Error('Partpile is waiting for Firebase setup.')
  return database
}

export const statuses = ['To do', 'In progress', 'Submitted', 'Needs revision', 'Approved'] as const
export type Status = typeof statuses[number]
export type PartFields = { title: string; instructions: string; assignee: string; due: string }
export type Project = { id: string; title: string; description: string; ownerId: string; inviteCode: string }
export type Member = { id: string; name: string }
export type Part = PartFields & {
  id: string; status: Status; latest: string; version: number; feedback: string
}
export type Revision = {
  id: string; author: string; text: string; link: string; version: number; createdAt: Timestamp | null
}
type Fail = (error: Error) => void
const projectRef = (id: string) => doc(db(), 'projects', id)
const memberRef = (id: string, uid: string) => doc(projectRef(id), 'members', uid)
const projectIndex = (uid: string) => collection(db(), 'users', uid, 'projects')
const partRef = (id: string, part: string) => doc(projectRef(id), 'parts', part)
const row = <T,>(item: { id: string; data: () => DocumentData }) => ({ ...item.data(), id: item.id }) as T

export function watchProjects(uid: string, done: (ids: string[]) => void, fail: Fail) {
  return onSnapshot(query(projectIndex(uid), orderBy('joinedAt', 'asc')), { includeMetadataChanges: true },
    value => done(value.docs.filter(item => !item.metadata.hasPendingWrites).map(item => item.id)), fail)
}
export function watchProject(id: string, done: (project: Project | null) => void, fail: Fail) {
  return onSnapshot(projectRef(id), value => done(value.exists() ? row<Project>(value) : null), fail)
}
export function watchMembers(id: string, done: (members: Member[]) => void, fail: Fail) {
  return onSnapshot(query(collection(projectRef(id), 'members'), orderBy('name')), value => done(value.docs.map(row<Member>)), fail)
}
export function watchParts(id: string, done: (parts: Part[]) => void, fail: Fail) {
  return onSnapshot(query(collection(projectRef(id), 'parts'), orderBy('createdAt')), value => done(value.docs.map(row<Part>)), fail)
}
export function watchRevisions(id: string, part: string, done: (versions: Revision[]) => void, fail: Fail) {
  return onSnapshot(query(collection(partRef(id, part), 'revisions'), orderBy('version', 'desc')), value => done(value.docs.map(row<Revision>)), fail)
}

export async function getRevision(id: string, part: Part) {
  const item = await getDoc(doc(partRef(id, part.id), 'revisions', part.latest))
  if (!item.exists()) throw new Error('An approved draft is unavailable. Try again.')
  return row<Revision>(item)
}

export async function createProject(uid: string, name: string, title: string, description: string) {
  const project = doc(collection(db(), 'projects'))
  const invite = doc(collection(db(), 'invites'))
  const batch = writeBatch(db())
  batch.set(project, { title, description, ownerId: uid, inviteCode: invite.id, createdAt: serverTimestamp() })
  batch.set(invite, { projectId: project.id, createdAt: serverTimestamp() })
  batch.set(memberRef(project.id, uid), { name, inviteCode: invite.id, joinedAt: serverTimestamp() })
  batch.set(doc(projectIndex(uid), project.id), { joinedAt: serverTimestamp() })
  await batch.commit()
  return project.id
}

export async function joinProject(uid: string, name: string, inviteCode: string) {
  if (!/^[A-Za-z0-9]{20}$/.test(inviteCode)) throw new Error('Enter a valid invite link or code.')
  const invite = await getDoc(doc(db(), 'invites', inviteCode))
  if (!invite.exists()) throw new Error('This invite was not found.')
  const id: string = invite.data().projectId
  const index = doc(projectIndex(uid), id)
  if ((await getDoc(index)).exists()) return id
  const batch = writeBatch(db())
  batch.set(memberRef(id, uid), { name, inviteCode, joinedAt: serverTimestamp() })
  batch.set(index, { joinedAt: serverTimestamp() })
  await batch.commit()
  return id
}

export function savePart(project: string, fields: PartFields, id?: string) {
  if (id) return updateDoc(partRef(project, id), fields)
  return setDoc(doc(collection(projectRef(project), 'parts')), {
    ...fields, status: 'To do', latest: '', version: 0, feedback: '', createdAt: serverTimestamp(),
  })
}
export function startPart(project: string, part: string) {
  return updateDoc(partRef(project, part), { status: 'In progress' })
}
export function submitPart(project: string, part: string, uid: string, text: string, link: string) {
  const ref = partRef(project, part)
  const draft = doc(collection(ref, 'revisions'))
  return runTransaction(db(), async transaction => {
    const value = (await transaction.get(ref)).data()
    if (!value || value.assignee !== uid) throw new Error('This part is no longer assigned to you.')
    if (value.status === 'Approved') throw new Error('This part has already been approved.')
    const version = value.version + 1
    transaction.set(draft, { author: uid, text, link, version, createdAt: serverTimestamp() })
    transaction.update(ref, { latest: draft.id, version, status: 'Submitted', feedback: '' })
  })
}
export function reviewPart(project: string, part: string, draft: string, status: 'Approved' | 'Needs revision', feedback: string) {
  const ref = partRef(project, part)
  return runTransaction(db(), async transaction => {
    const value = (await transaction.get(ref)).data()
    if (!value || value.latest !== draft || value.status !== 'Submitted') throw new Error('The submission changed. Review the latest version first.')
    transaction.update(ref, { status, feedback })
  })
}
