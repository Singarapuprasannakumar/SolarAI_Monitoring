import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Inspection from './pages/Inspection';
import PerformanceMonitoring from './pages/PerformanceMonitoring';
import Array3DView from './pages/Array3DView';
import PredictionHistory from './pages/PredictionHistory';
import AlertsRecommendations from './pages/AlertsRecommendations';
import Maintenance from './pages/Maintenance';
import ReportsSettings from './pages/ReportsSettings';

// Note: DigitalTwin.tsx and SolarFarm.tsx are preserved on disk for future
// approval, but intentionally excluded from primary navigation per the
// approved Solar_AI_Monitor_Zeroth_Review PPT and signed project scope.

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/inspection" element={<Inspection />} />
        <Route path="/performance" element={<PerformanceMonitoring />} />
        <Route path="/3d-view" element={<Array3DView />} />
        <Route path="/history" element={<PredictionHistory />} />
        <Route path="/alerts" element={<AlertsRecommendations />} />
        <Route path="/maintenance" element={<Maintenance />} />
        <Route path="/settings" element={<ReportsSettings mode="settings" />} />
        {/* Compatibility redirects */}
        <Route path="/predictive" element={<Navigate to="/performance" replace />} />
        <Route path="/reports" element={<Navigate to="/history" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
