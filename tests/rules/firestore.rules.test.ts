import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where } from 'firebase/firestore';

let env: RulesTestEnvironment;

const ALICE = 'alice';
const BOB = 'bob';
const EVE = 'eve';

const authed = (uid: string) =>
  env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore();

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'guardly-rules-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const uid of [ALICE, BOB, EVE]) {
      await setDoc(doc(db, 'users', uid), {
        uid,
        email: `${uid}@example.com`,
        displayName: uid,
        fcmToken: `token-${uid}`,
      });
    }
    // Bob, Alice'in izleyicisi.
    await setDoc(doc(db, 'watchRequests', 'req1'), {
      fromUserId: ALICE, toUserId: BOB, fromEmail: 'alice@example.com', status: 'accepted',
    });
    await setDoc(doc(db, 'watchRelationships', `${ALICE}_${BOB}`), {
      protectedUserId: ALICE, watcherUserId: BOB, requestId: 'req1', createdAt: 1,
    });
    await setDoc(doc(db, 'journeys', 'j1'), {
      userId: ALICE, status: 'active', contactUids: [BOB], location: null,
    });
  });
});

describe('users', () => {
  it('owner and related users can read a profile, strangers cannot', async () => {
    await assertSucceeds(getDoc(doc(authed(ALICE), 'users', ALICE)));
    await assertSucceeds(getDoc(doc(authed(BOB), 'users', ALICE)));
    await assertFails(getDoc(doc(authed(EVE), 'users', ALICE)));
  });

  it('nobody can list all users', async () => {
    await assertFails(getDocs(collection(authed(ALICE), 'users')));
  });

  it('a user cannot change their own e-mail or uid', async () => {
    await assertSucceeds(updateDoc(doc(authed(ALICE), 'users', ALICE), { displayName: 'A' }));
    await assertFails(updateDoc(doc(authed(ALICE), 'users', ALICE), { email: 'x@example.com' }));
  });
});

describe('journeys', () => {
  it('owner and listed contacts can read, others cannot', async () => {
    await assertSucceeds(getDoc(doc(authed(ALICE), 'journeys', 'j1')));
    await assertSucceeds(getDoc(doc(authed(BOB), 'journeys', 'j1')));
    await assertFails(getDoc(doc(authed(EVE), 'journeys', 'j1')));
  });

  it('only the owner can update location, status and expiry', async () => {
    await assertSucceeds(updateDoc(doc(authed(ALICE), 'journeys', 'j1'), {
      location: { latitude: 1, longitude: 2, accuracy: 3 }, expiresAt: new Date(),
    }));
    await assertSucceeds(updateDoc(doc(authed(ALICE), 'journeys', 'j1'), { status: 'triggered' }));
    await assertFails(updateDoc(doc(authed(BOB), 'journeys', 'j1'), { status: 'ended' }));
  });

  it('owner cannot change who is watching an existing journey', async () => {
    await assertFails(updateDoc(doc(authed(ALICE), 'journeys', 'j1'), { contactUids: [BOB, EVE] }));
  });

  it('a journey cannot be created for someone else', async () => {
    await assertFails(setDoc(doc(authed(EVE), 'journeys', 'j2'), {
      userId: ALICE, status: 'active', contactUids: [],
    }));
  });

  it('journeys cannot be deleted from the app', async () => {
    await assertFails(deleteDoc(doc(authed(ALICE), 'journeys', 'j1')));
  });

  it('a watcher can query journeys they are listed on', async () => {
    const q = query(collection(authed(BOB), 'journeys'), where('contactUids', 'array-contains', BOB));
    await assertSucceeds(getDocs(q));
  });
});

describe('watch relationships', () => {
  it('cannot add yourself as a watcher without an accepted request', async () => {
    await assertFails(setDoc(doc(authed(EVE), 'watchRelationships', `${ALICE}_${EVE}`), {
      protectedUserId: ALICE, watcherUserId: EVE, requestId: 'req1', createdAt: 1,
    }));
  });

  it('relationships cannot be modified or deleted from the app', async () => {
    await assertFails(updateDoc(doc(authed(ALICE), 'watchRelationships', `${ALICE}_${BOB}`), { createdAt: 2 }));
    await assertFails(deleteDoc(doc(authed(ALICE), 'watchRelationships', `${ALICE}_${BOB}`)));
  });
});

describe('watch requests', () => {
  it('only the recipient can accept a pending request', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'watchRequests', 'req2'), {
        fromUserId: EVE, toUserId: ALICE, fromEmail: 'eve@example.com', status: 'pending',
      });
    });
    await assertFails(updateDoc(doc(authed(EVE), 'watchRequests', 'req2'), { status: 'accepted' }));
    await assertSucceeds(updateDoc(doc(authed(ALICE), 'watchRequests', 'req2'), { status: 'accepted' }));
  });

  it('a request cannot be sent with someone else\'s e-mail', async () => {
    await assertFails(setDoc(doc(authed(EVE), 'watchRequests', 'req3'), {
      fromUserId: EVE, toUserId: BOB, fromEmail: 'alice@example.com', status: 'pending',
    }));
  });
});

describe('everything else', () => {
  it('unknown collections (e.g. old live-stream data) are closed', async () => {
    await assertFails(setDoc(doc(authed(ALICE), 'journeys', 'j1', 'webrtc', 'offer'), { sdp: 'x' }));
    await assertFails(getDoc(doc(authed(ALICE), 'streams', 'x')));
  });
});
