/* Configuración pública de Firebase para Racha Infinita (proyecto racha-infinita).
 * Es configuración pública del cliente web, no una contraseña.
 * Con esto se activa la tabla global (leaderboard) en Firestore. */
window.RACHA_FIREBASE_CONFIG = {
  apiKey: "AIzaSyBD_T7j8gefUGv-pBJJtEDMRYxVmgnPJzk",
  authDomain: "racha-infinita.firebaseapp.com",
  projectId: "racha-infinita",
  storageBucket: "racha-infinita.firebasestorage.app",
  messagingSenderId: "1054616043668",
  appId: "1:1054616043668:web:abfbb416914c4d4fd93481"
};

/* Client ID OAuth web del MISMO proyecto racha-infinita (Google Identity
 * Services): su id_token tiene la audiencia que Firebase Auth acepta. */
window.RACHA_GOOGLE_CLIENT_ID = "1054616043668-lam1urmcnah4tocf74q3hldoca3a1fo1.apps.googleusercontent.com";
