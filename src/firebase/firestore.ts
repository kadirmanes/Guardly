import {
  doc, setDoc, getDoc, updateDoc, addDoc,
  collection, query, where, getDocs, onSnapshot,
  serverTimestamp, writeBatch, Timestamp,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import type { User } from 'firebase/auth';
import { auth, db, storage } from './config';
import { postApi } from '../lib/api';
import { commitUpdate, shouldUseNativeWrites } from './rest';
import type { AppUser, Journey, JourneyLocation, WatchRequest, WatchRelationship } from '../types';

// ─── Kullanıcı ───────────────────────────────────────────────────────────────

export const upsertUser = async (user: User, displayName?: string) => {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      uid: user.uid,
      email: user.email?.toLowerCase() ?? null,
      displayName: displayName ?? user.displayName ?? user.email?.split('@')[0],
      fcmToken: null,
      createdAt: serverTimestamp(),
    });
  }
};

export const saveFcmToken = async (uid: string, token: string) => {
  await updateDoc(doc(db, 'users', uid), { fcmToken: token });
};

export const savePhoneNumber = async (uid: string, phoneNumber: string) => {
  await updateDoc(doc(db, 'users', uid), { phoneNumber });
};

export const saveDisplayName = async (uid: string, displayName: string) => {
  await updateDoc(doc(db, 'users', uid), { displayName });
};

export const getUserById = async (uid: string): Promise<AppUser | null> => {
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return null;
  return snap.data() as AppUser;
};

/** Başka kullanıcıların arayabileceği asgari profil (e-posta/telefon/FCM token içermez). */
export interface UserLookupResult {
  uid: string;
  displayName: string;
}

/**
 * E-posta ile tam eşleşen kullanıcıyı sunucu üzerinden bulur. Firestore kuralları
 * başka kullanıcıların profillerini listelemeye izin vermediği için arama
 * /api/lookup-user uç noktasıyla yapılır.
 */
export const lookupUserByEmail = async (email: string): Promise<UserLookupResult | null> => {
  const currentUser = auth.currentUser;
  if (!currentUser) return null;
  const idToken = await currentUser.getIdToken();
  const { user } = await postApi<{ user: UserLookupResult | null }>(
    '/api/lookup-user',
    idToken,
    { email: email.toLowerCase().trim() }
  );
  return user;
};

// ─── Journey ─────────────────────────────────────────────────────────────────

export const createJourney = async (
  userId: string,
  displayName: string,
  durationMinutes: number,
  vehicleInfo: string,
  contactUids: string[] = [],
  expiresAt: Date | null = null
): Promise<string> => {
  // Önceki aktif/tetiklenmiş yolculukları temizle
  const oldQ = query(
    collection(db, 'journeys'),
    where('userId', '==', userId),
    where('status', 'in', ['active', 'alert', 'triggered'])
  );
  const oldSnap = await getDocs(oldQ);
  await Promise.all(
    oldSnap.docs.map(d =>
      updateDoc(d.ref, { status: 'ended', endedAt: serverTimestamp() })
    )
  );

  const ref = await addDoc(collection(db, 'journeys'), {
    userId,
    displayName,
    status: 'active',
    startedAt: serverTimestamp(),
    endedAt: null,
    durationMinutes,
    vehicleInfo,
    triggerReason: null,
    location: null,
    contactUids,
    // Sunucudaki nöbetçi (functions/src/sentinel.ts) bu zamandan sonra hâlâ yanıt yoksa
    // izleyicilere haber verir.
    expiresAt: expiresAt ? Timestamp.fromDate(expiresAt) : null,
  });
  return ref.id;
};

export const updateJourneyLocation = async (journeyId: string, loc: JourneyLocation) => {
  const { updatedAt: _ignored, ...location } = loc;
  if (shouldUseNativeWrites()) {
    await commitUpdate({
      collection: 'journeys',
      docId: journeyId,
      data: { location },
      serverTimestampPaths: ['location.updatedAt'],
    });
    return;
  }
  await updateDoc(doc(db, 'journeys', journeyId), {
    location: { ...location, updatedAt: serverTimestamp() },
  });
};

export const updateJourneyStatus = async (
  journeyId: string,
  status: Journey['status'],
  triggerReason?: string
) => {
  const data: Record<string, unknown> = { status };
  if (triggerReason) data.triggerReason = triggerReason;
  if (shouldUseNativeWrites()) {
    await commitUpdate({
      collection: 'journeys',
      docId: journeyId,
      data,
      serverTimestampPaths: status === 'ended' ? ['endedAt'] : [],
    });
    return;
  }
  if (status === 'ended') data.endedAt = serverTimestamp();
  await updateDoc(doc(db, 'journeys', journeyId), data);
};

/** Yolculuğun bitiş zamanını günceller (süre uzatıldığında). Sunucudaki nöbetçi bunu izler. */
export const updateJourneyExpiry = async (journeyId: string, expiresAt: Date) => {
  if (shouldUseNativeWrites()) {
    await commitUpdate({ collection: 'journeys', docId: journeyId, data: { expiresAt } });
    return;
  }
  await updateDoc(doc(db, 'journeys', journeyId), { expiresAt: Timestamp.fromDate(expiresAt) });
};

export const uploadEmergencyAudio = async (journeyId: string, audioBlob: Blob) => {
  const fileRef = ref(storage, `emergencies/${journeyId}/audio_${Date.now()}.webm`);
  await uploadBytes(fileRef, audioBlob);
  const url = await getDownloadURL(fileRef);
  await updateDoc(doc(db, 'journeys', journeyId), { emergencyAudioUrl: url });
  return url;
};

export const subscribeToJourney = (
  journeyId: string,
  callback: (journey: Journey | null) => void
) => {
  return onSnapshot(doc(db, 'journeys', journeyId), (snap) => {
    if (!snap.exists()) { callback(null); return; }
    callback({ id: snap.id, ...snap.data() } as Journey);
  });
};

export const subscribeToActiveJourneyForUser = (
  userId: string,
  callback: (journey: Journey | null) => void
) => {
  const q = query(
    collection(db, 'journeys'),
    where('userId', '==', userId),
    where('status', 'in', ['active', 'alert', 'triggered'])
  );
  return onSnapshot(q, (snap) => {
    if (snap.empty) { callback(null); return; }
    // En son başlayan yolculuğu seç
    const sorted = snap.docs.sort((a, b) => {
      const aT = (a.data().startedAt as any)?.seconds ?? 0;
      const bT = (b.data().startedAt as any)?.seconds ?? 0;
      return bT - aT;
    });
    const latest = sorted[0];
    callback({ id: latest.id, ...latest.data() } as Journey);
  });
};

// ─── Watch Requests ───────────────────────────────────────────────────────────

export const sendWatchRequest = async (
  fromUserId: string,
  fromEmail: string,
  fromDisplayName: string,
  toUser: UserLookupResult,
  toEmail: string
): Promise<'sent' | 'already_exists'> => {
  // Zaten var mı?
  const existing = query(
    collection(db, 'watchRequests'),
    where('fromUserId', '==', fromUserId),
    where('toUserId', '==', toUser.uid),
    where('status', '==', 'pending')
  );
  const snap = await getDocs(existing);
  if (!snap.empty) return 'already_exists';

  await addDoc(collection(db, 'watchRequests'), {
    fromUserId,
    fromEmail: fromEmail.toLowerCase(),
    fromDisplayName,
    toUserId: toUser.uid,
    toEmail: toEmail.toLowerCase().trim(),
    status: 'pending',
    createdAt: serverTimestamp(),
  });
  return 'sent';
};

/** İlişki belgelerinin deterministik kimliği; Firestore kuralları bu biçime dayanır. */
export const watchRelationshipId = (protectedUserId: string, watcherUserId: string) =>
  `${protectedUserId}_${watcherUserId}`;

export const respondToWatchRequest = async (
  requestId: string,
  accept: boolean,
  fromUserId: string,
  toUserId: string
) => {
  const batch = writeBatch(db);
  batch.update(doc(db, 'watchRequests', requestId), {
    status: accept ? 'accepted' : 'rejected',
    respondedAt: serverTimestamp(),
  });

  if (accept) {
    // Çift yönlü: ikisi de birbirini izleyebilir. Kurallar, ilişkinin ancak bu
    // istek aynı yazma işleminde kabul edildiğinde kurulmasına izin verir.
    const pairs: Array<[string, string]> = [
      [fromUserId, toUserId],
      [toUserId, fromUserId],
    ];
    const refs = pairs.map(([protectedUserId, watcherUserId]) =>
      doc(db, 'watchRelationships', watchRelationshipId(protectedUserId, watcherUserId))
    );
    const existing = await Promise.all(refs.map(ref => getDoc(ref)));
    pairs.forEach(([protectedUserId, watcherUserId], i) => {
      if (existing[i].exists()) return; // ilişki zaten varsa tekrar yazma
      batch.set(refs[i], {
        protectedUserId,
        watcherUserId,
        requestId,
        createdAt: serverTimestamp(),
      });
    });
  }

  await batch.commit();
};

/** Benim gönderdiğim bekleyen istekler */
export const subscribeToPendingSentRequests = (
  fromUserId: string,
  callback: (requests: WatchRequest[]) => void
) => {
  const q = query(
    collection(db, 'watchRequests'),
    where('fromUserId', '==', fromUserId),
    where('status', '==', 'pending')
  );
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map(d => ({ id: d.id, ...d.data() } as WatchRequest)));
  });
};

export const subscribeToPendingRequests = (
  toUserId: string,
  callback: (requests: WatchRequest[]) => void
) => {
  const q = query(
    collection(db, 'watchRequests'),
    where('toUserId', '==', toUserId),
    where('status', '==', 'pending')
  );
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map(d => ({ id: d.id, ...d.data() } as WatchRequest)));
  });
};

/** Beni izlemeyi kabul etmiş kullanıcıların UID listesini döner */
export const getMyWatchers = async (protectedUserId: string): Promise<string[]> => {
  const q = query(
    collection(db, 'watchRelationships'),
    where('protectedUserId', '==', protectedUserId)
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => d.data().watcherUserId as string);
};

/**
 * Birden fazla kullanıcının profilini UID listesiyle çeker. Kurallar yalnızca
 * tek belge okumaya (ilişkili kullanıcılar için) izin verdiğinden sorgu yerine
 * belge belge okunur; okunamayan profiller atlanır.
 */
export const getUsersByIds = async (uids: string[]): Promise<AppUser[]> => {
  const unique = Array.from(new Set(uids));
  const snaps = await Promise.all(
    unique.map(uid => getDoc(doc(db, 'users', uid)).catch(() => null))
  );
  return snaps
    .filter((snap): snap is NonNullable<typeof snap> => Boolean(snap?.exists()))
    .map(snap => snap.data() as AppUser);
};

export const subscribeToWatchRelationships = (
  watcherUserId: string,
  callback: (rels: WatchRelationship[]) => void
) => {
  const q = query(
    collection(db, 'watchRelationships'),
    where('watcherUserId', '==', watcherUserId)
  );
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map(d => ({ id: d.id, ...d.data() } as WatchRelationship)));
  });
};

// ─── Watcher: izlenen yolculuklar ────────────────────────────────────────────

export const subscribeToWatchedJourneys = (
  watcherUid: string,
  callback: (active: import('../types').Journey[], past: import('../types').Journey[]) => void
) => {
  const q = query(
    collection(db, 'journeys'),
    where('contactUids', 'array-contains', watcherUid)
  );
  return onSnapshot(q, (snap) => {
    const all = snap.docs.map(d => ({ id: d.id, ...d.data() } as import('../types').Journey));
    const active = all
      .filter(j => j.status === 'active' || j.status === 'alert' || j.status === 'triggered')
      .sort((a, b) => {
        const aT = (a.startedAt as any)?.seconds ?? 0;
        const bT = (b.startedAt as any)?.seconds ?? 0;
        return bT - aT;
      });
    const past = all
      .filter(j => j.status === 'ended')
      .sort((a, b) => {
        const aT = (a.startedAt as any)?.seconds ?? 0;
        const bT = (b.startedAt as any)?.seconds ?? 0;
        return bT - aT;
      })
      .slice(0, 20);
    callback(active, past);
  });
};
