// Kicks al Toque — conexión única a Firebase.
// Todas las páginas importan desde aquí, así la configuración y la versión
// del SDK viven en un solo archivo.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js';
import {
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
} from 'https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js';

// Estos valores identifican el proyecto; no son secretos. Lo que protege los
// datos son las reglas de Firestore (archivo firestore.rules).
export const firebaseConfig = {
  apiKey: 'AIzaSyBtbxfdaaX6nSO5MIIB03qkjYT-8B_ygbk',
  authDomain: 'pagina-web-prueba-3e7a2.firebaseapp.com',
  projectId: 'pagina-web-prueba-3e7a2',
  storageBucket: 'pagina-web-prueba-3e7a2.firebasestorage.app',
  messagingSenderId: '362887760066',
  appId: '1:362887760066:web:e9e56abae7418bea50135b',
};

export const app = initializeApp(firebaseConfig);

// Solo correo y contraseña: sin ventanas emergentes ni iframes de terceros.
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
});
auth.languageCode = 'es';

export const db = getFirestore(app);

// Segunda conexión SIN sesión, usada solo por el diagnóstico de seguridad del
// panel para comprobar qué puede hacer un visitante anónimo.
export function conexionAnonima() {
  const appAnon = initializeApp(firebaseConfig, 'diagnostico-' + Date.now());
  return getFirestore(appAnon);
}

export {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
} from 'https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js';

export {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  onSnapshot,
  writeBatch,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js';
