import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from "firebase/auth";
import {
  getFirestore,
  doc,
  getDocFromServer,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  collection,
  query,
  where,
  limit,
  getDocs,
  serverTimestamp,
} from "firebase/firestore";
import firebaseConfig from "../firebase-applet-config.json";

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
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
  console.error("Firestore Error:", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
      return false;
    }
    // Permission denied on nonexistent test/connection doc still proves online connectivity
    return true;
  }
}

export async function signInWithGoogle(): Promise<User | null> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export interface CloudUserProgress {
  xp: number;
  streak: number;
  masteredIds: string[];
  enrolledCourseIds: string[];
}

export async function loadUserProgressFromCloud(
  user: User
): Promise<CloudUserProgress | null> {
  const path = `users/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      xp: typeof data.xp === "number" ? data.xp : 65,
      streak: typeof data.streak === "number" ? data.streak : 5,
      masteredIds: Array.isArray(data.masteredIds) ? data.masteredIds : [],
      enrolledCourseIds: Array.isArray(data.enrolledCourseIds) ? data.enrolledCourseIds : [],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncUserProgressToCloud(
  user: User,
  progress: CloudUserProgress
): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, "users", user.uid);
    const snap = await getDoc(ref);
    const sanitizedMastered = progress.masteredIds.slice(0, 200);
    const sanitizedCourses = progress.enrolledCourseIds.slice(0, 50);

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: (user.displayName || "Sinh viên Z-Chinese").slice(0, 120),
        role: "student",
        mssv: "221045",
        xp: Math.max(0, Math.min(1000000, Math.round(progress.xp))),
        streak: Math.max(0, Math.min(10000, Math.round(progress.streak))),
        masteredIds: sanitizedMastered,
        enrolledCourseIds: sanitizedCourses,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        xp: Math.max(0, Math.min(1000000, Math.round(progress.xp))),
        streak: Math.max(0, Math.min(10000, Math.round(progress.streak))),
        masteredIds: sanitizedMastered,
        enrolledCourseIds: sanitizedCourses,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveAssignmentToCloud(
  user: User,
  payload: {
    classId: string;
    title: string;
    targetHanzi: string;
    targetPinyin: string;
    errorGroup: "g1" | "g2" | "g3" | "g4";
    dueDate: string;
  }
): Promise<string> {
  const path = "assignments";
  try {
    const docRef = await addDoc(collection(db, path), {
      ownerId: user.uid,
      classId: payload.classId.slice(0, 64),
      title: payload.title.slice(0, 180),
      targetHanzi: payload.targetHanzi.slice(0, 240),
      targetPinyin: payload.targetPinyin.slice(0, 320),
      errorGroup: payload.errorGroup,
      dueDate: payload.dueDate.slice(0, 40),
      status: "active",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveSubmissionToCloud(
  user: User,
  payload: {
    studentName: string;
    hanzi: string;
    pinyin: string;
    errorGroup: "g1" | "g2" | "g3" | "g4";
    overallScore: number;
    toneScore: number;
    fluencyScore: number;
    accuracyScore: number;
    aiFeedback: string;
  }
): Promise<string> {
  const path = "submissions";
  try {
    const docRef = await addDoc(collection(db, path), {
      studentId: user.uid,
      studentName: payload.studentName.slice(0, 120),
      hanzi: payload.hanzi.slice(0, 240),
      pinyin: payload.pinyin.slice(0, 320),
      errorGroup: payload.errorGroup,
      overallScore: Math.max(0, Math.min(100, Math.round(payload.overallScore))),
      toneScore: Math.max(0, Math.min(100, Math.round(payload.toneScore))),
      fluencyScore: Math.max(0, Math.min(100, Math.round(payload.fluencyScore))),
      accuracyScore: Math.max(0, Math.min(100, Math.round(payload.accuracyScore))),
      aiFeedback: payload.aiFeedback.slice(0, 2000),
      reviewStatus: "pending",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchUserSubmissionsFromCloud(user: User) {
  const path = "submissions";
  try {
    const q = query(
      collection(db, path),
      where("studentId", "==", user.uid),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
