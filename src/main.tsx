import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './redesign.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root element was not found in index.html');

createRoot(container).render(<App />);
