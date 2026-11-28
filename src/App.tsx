import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Login } from './components/Login';
import { Splash } from './components/Splash';
import { assetUrl } from './lib/assets';
import { AppProvider, useApp } from './state/AppContext';
import { ToastProvider } from './state/ToastContext';
import { CustomerDetail } from './pages/CustomerDetail';
import { Customers } from './pages/Customers';
import { Dashboard } from './pages/Dashboard';
import { Expenses } from './pages/Expenses';
import { InvoiceDetail } from './pages/InvoiceDetail';
import { Invoices } from './pages/Invoices';
import { Ledger } from './pages/Ledger';
import { NewBill } from './pages/NewBill';
import { Outstanding } from './pages/Outstanding';
import { Payments } from './pages/Payments';
import { Products } from './pages/Products';
import { Reports } from './pages/Reports';
import { SettingsPage } from './pages/SettingsPage';
import { Spinner } from './components/ui';

export default function App() {
  return (
    <ToastProvider>
      <AppProvider>
        <Root />
      </AppProvider>
    </ToastProvider>
  );
}

function Root() {
  const { mode } = useApp();

  return (
    <>
      <Splash />
      {mode === 'loading' ? (
        <BootScreen />
      ) : mode === 'signed-out' ? (
        <Login />
      ) : (
        <HashRouter>
          <Layout>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/bill/new" element={<NewBill key="new" />} />
              <Route path="/bill/:id/edit" element={<NewBill key="edit" />} />
              <Route path="/invoices" element={<Invoices />} />
              <Route path="/invoices/:id" element={<InvoiceDetail />} />
              <Route path="/payments" element={<Payments />} />
              <Route path="/outstanding" element={<Outstanding />} />
              <Route path="/ledger" element={<Ledger />} />
              <Route path="/customers" element={<Customers />} />
              <Route path="/customers/:id" element={<CustomerDetail />} />
              <Route path="/products" element={<Products />} />
              {/* The frame price list now lives inside Products & Rates (1.0.1). */}
              <Route path="/frames" element={<Navigate to="/products" replace />} />
              <Route path="/expenses" element={<Expenses />} />
              <Route path="/reports" element={<Reports />} />
              {/* Backup and updates moved inside Settings (1.0.1). */}
              <Route path="/backup" element={<Navigate to="/settings?tab=backup" replace />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/about" element={<Navigate to="/settings?tab=about" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Layout>
        </HashRouter>
      )}
    </>
  );
}

function BootScreen() {
  return (
    <div className="boot-screen">
      <img className="boot-logo" src={assetUrl('logo.png')} alt="Siragu Digital Printing" />
      <Spinner label="Preparing your billing workspace…" />
    </div>
  );
}
