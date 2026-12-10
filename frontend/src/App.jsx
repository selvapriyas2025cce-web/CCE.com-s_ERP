import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Shell from './components/Shell.jsx';
import { useAuth } from './context/AuthContext.jsx';

const Login = lazy(() => import('./pages/Login.jsx'));
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Leads = lazy(() => import('./pages/Leads.jsx'));
const CallCenter = lazy(() => import('./pages/CallCenter.jsx'));
const Branches = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.Branches })));
const Calls = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.Calls })));
const Customers = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.Customers })));
const Employees = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.Employees })));
const FollowUps = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.FollowUps })));
const ForgotPassword = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.ForgotPassword })));
const Notifications = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.Notifications })));
const Profile = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.Profile })));
const Recordings = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.Recordings })));
const Reports = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.Reports })));
const Settings = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.Settings })));
const Teams = lazy(() => import('./pages/WorkspacePages.jsx').then((module) => ({ default: module.Teams })));

function Landing() { const { user } = useAuth(); return user ? <Dashboard /> : <Navigate to="/login" replace />; }
export default function App() {
  return <Suspense fallback={<div className="loading-screen">Loading your workspace…</div>}><Routes>
    <Route path="/login" element={<Login />} />
    <Route path="/forgot-password" element={<ForgotPassword />} />
    <Route element={<ProtectedRoute />}><Route element={<Shell />}>
      <Route index element={<Landing />} />
      <Route path="branches" element={<Branches />} />
      <Route path="employees" element={<Employees />} />
      <Route path="teams" element={<Teams />} />
      <Route path="leads" element={<Leads />} />
      <Route path="customers" element={<Customers />} />
      <Route path="call-centre" element={<CallCenter />} />
      <Route path="calls" element={<Calls />} />
      <Route path="follow-ups" element={<FollowUps />} />
      <Route path="recordings" element={<Recordings />} />
      <Route path="reports" element={<Reports />} />
      <Route path="notifications" element={<Notifications />} />
      <Route path="settings" element={<Settings />} />
      <Route path="profile" element={<Profile />} />
      <Route path="*" element={<Landing />} />
    </Route></Route>
  </Routes></Suspense>;
}
