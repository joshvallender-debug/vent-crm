import { lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { GenesisSection } from './lib/genesis';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Customers = lazy(() => import('./pages/Customers'));
const WorkOrders = lazy(() => import('./pages/WorkOrders'));
const PartsInventory = lazy(() => import('./pages/PartsInventory'));
const Vendors = lazy(() => import('./pages/Vendors'));
const Vehicles = lazy(() => import('./pages/Vehicles'));
const Settings = lazy(() => import('./pages/Settings'));
const CustomerBalanceReport = lazy(() => import('./pages/CustomerBalanceReport'));
const CustomerInvoice = lazy(() => import('./pages/CustomerInvoice'));
const NewJob = lazy(() => import('./pages/NewJob'));
const Files = lazy(() => import('./pages/Files'));

function Section({ name, children }: { name: string; children: React.ReactNode }) {
  return <GenesisSection name={name}>{children}</GenesisSection>;
}

const App: React.FC = () => {
  useEffect(() => {
    document.title = 'vEnt Auto';
  }, []);

  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Section name="Dashboard"><Dashboard /></Section>} />
          <Route path="/customers" element={<Section name="Customers"><Customers /></Section>} />
          <Route path="/work-orders" element={<Section name="Work orders"><WorkOrders /></Section>} />
          <Route path="/vehicles" element={<Section name="Vehicles"><Vehicles /></Section>} />
          <Route path="/parts" element={<Section name="Inventory"><PartsInventory /></Section>} />
          <Route path="/vendors" element={<Section name="Vendors"><Vendors /></Section>} />
          <Route path="/settings" element={<Section name="Settings"><Settings /></Section>} />
          <Route path="/balances" element={<Section name="Customer balance report"><CustomerBalanceReport /></Section>} />
          <Route path="/invoices" element={<Section name="Invoice preview"><CustomerInvoice /></Section>} />
          <Route path="/new-job" element={<Section name="New job"><NewJob /></Section>} />
          <Route path="/files" element={<Section name="Files"><Files /></Section>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
};

export default App;
