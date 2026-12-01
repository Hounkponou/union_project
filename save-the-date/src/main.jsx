import React, { Suspense, lazy } from 'react'
import ReactDOM from 'react-dom/client'
import './App.css'

// Chargement à la demande : la lib du scanner (html5-qrcode, ~400 Ko)
// n'est téléchargée que pour la page scanner, pas pour les invités.
const App = lazy(() => import('./App.jsx'))
const Invitation = lazy(() => import('./Invitation.jsx'))
const Scanner = lazy(() => import('./Scanner.jsx'))

const params = new URLSearchParams(window.location.search);
const pageType = params.get('type');

// L'Aiguilleur intelligent
let ComponentToRender = <App />; // Par défaut, le Save the Date

if (pageType === 'invitation') {
  ComponentToRender = <Invitation />;
} else if (pageType === 'scanner') {
  ComponentToRender = <Scanner />; // Lien secret pour les hôtesses !
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      {ComponentToRender}
    </Suspense>
  </React.StrictMode>,
)
