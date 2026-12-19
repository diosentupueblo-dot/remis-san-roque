import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createResilientFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createResilientFirestore();
export const auth = getAuth(app);

export const ADMIN_EMAIL = 'diosentupueblo@gmail.com';

export function isOperatorUser(user: User | null): boolean {
  if (!user || !user.email) return false;
  return (
    user.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase() &&
    user.emailVerified
  );
}

export async function signInWithGoogle(forceAccountSelect = false): Promise<User> {
  const provider = new GoogleAuthProvider();
  if (forceAccountSelect) {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

/**
 * Permite que la UI responda de inmediato con caché local cuando hay poca señal o sin conexión,
 * sin ocultar errores reales de permisos o validación.
 */
export async function commitWithLowSignalGrace(
  operation: Promise<unknown>,
  operationType: OperationType,
  path: string,
  graceMs = 2800
): Promise<'synced' | 'queued'> {
  let settled = false;

  const monitored = operation
    .then(() => {
      settled = true;
      return 'synced' as const;
    })
    .catch((err) => {
      settled = true;
      handleFirestoreError(err, operationType, path);
    });

  const timer = new Promise<'queued'>((resolve) => {
    window.setTimeout(() => {
      if (!settled) resolve('queued');
    }, graceMs);
  });

  return Promise.race([monitored, timer]);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Por favor verifica la configuración de Firebase.');
    }
  }
}

void testConnection();
