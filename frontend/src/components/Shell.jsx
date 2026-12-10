import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Activity, Bell, Building2, ChartNoAxesCombined, ChevronDown, CircleUserRound, Headset, LayoutDashboard, LogOut, Menu, PhoneCall, Settings, Users, UserRound, X } from 'lucide-react';
import { io } from 'socket.io-client';
import { useAuth } from '../context/AuthContext.jsx';

const navByRole = {
  super_admin: [['Overview', '/', LayoutDashboard], ['Branches', '/branches', Building2], ['Employees', '/employees', Users], ['Teams', '/teams', UserRound], ['CRM & leads', '/leads', CircleUserRound], ['Customers', '/customers', Users], ['Call centre', '/call-centre', Headset], ['Call history', '/calls', PhoneCall], ['Follow-ups', '/follow-ups', Activity], ['Recordings', '/recordings', PhoneCall], ['Reports', '/reports', ChartNoAxesCombined], ['Notifications', '/notifications', Bell], ['Settings', '/settings', Settings]],
  branch_admin: [['Overview', '/', LayoutDashboard], ['Employees', '/employees', Users], ['Teams', '/teams', UserRound], ['CRM & leads', '/leads', CircleUserRound], ['Customers', '/customers', Users], ['Call centre', '/call-centre', Headset], ['Call history', '/calls', PhoneCall], ['Follow-ups', '/follow-ups', Activity], ['Recordings', '/recordings', PhoneCall], ['Reports', '/reports', ChartNoAxesCombined], ['Notifications', '/notifications', Bell]],
  team_leader: [['Overview', '/', LayoutDashboard], ['Team', '/employees', Users], ['CRM & leads', '/leads', CircleUserRound], ['Customers', '/customers', Users], ['Call centre', '/call-centre', Headset], ['Call history', '/calls', PhoneCall], ['Follow-ups', '/follow-ups', Activity], ['Recordings', '/recordings', PhoneCall], ['Reports', '/reports', ChartNoAxesCombined], ['Notifications', '/notifications', Bell]],
  employee: [['Overview', '/', LayoutDashboard], ['My leads', '/leads', CircleUserRound], ['Customers', '/customers', Users], ['Call centre', '/call-centre', Headset], ['Call history', '/calls', PhoneCall], ['Follow-ups', '/follow-ups', Activity], ['Recordings', '/recordings', PhoneCall], ['Notifications', '/notifications', Bell]]
};

export default function Shell() {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [navError, setNavError] = useState('');
  const navigate = useNavigate();
  useEffect(() => {
    apiNotifications().then((items) => { setUnread(items.filter((item) => !item.readAt).length); setNavError(''); }).catch((error) => setNavError(error.response?.data?.message || 'Notifications are temporarily unavailable'));
    const socket = io(import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000', { transports: ['websocket'], auth: { token: localStorage.getItem('my-connect-token') } });
    socket.on('notification', () => setUnread((count) => count + 1));
    return () => socket.disconnect();
  }, [user._id]);
  const signOut = () => { logout(); navigate('/login'); };
  const name = user?.name || 'Workspace';
  return <div className="app-shell">
    {menuOpen && <button className="mobile-backdrop" onClick={() => setMenuOpen(false)} aria-label="Close navigation" />}
    <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark">M</div><div><strong>MY CONNECT</strong><small>Enterprise workspace</small></div><button className="icon-btn sidebar-close" onClick={() => setMenuOpen(false)}><X size={18} /></button></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav className="side-nav">{(navByRole[user?.role] || navByRole.employee).map(([label, path, Icon]) => <NavLink key={path} to={path} end={path === '/'} onClick={() => setMenuOpen(false)} className={({ isActive }) => `nav-link ${isActive ? 'nav-active' : ''}`}><Icon size={18} /><span>{label}</span>{path === '/notifications' && unread > 0 && <span className="nav-count">{unread}</span>}</NavLink>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><Headset size={18} /></div><strong>Need a hand?</strong><p>Your workspace support team is here to help.</p><button onClick={() => navigate('/profile')}>Visit profile <span>→</span></button></div><button className="nav-link" onClick={signOut}><LogOut size={18} /><span>Sign out</span></button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><button className="icon-btn mobile-menu" onClick={() => setMenuOpen(true)}><Menu size={21} /></button><div className="crumb"><span>Workspace</span><span className="crumb-dot">/</span><strong>Operations</strong></div>{navError && <span className="nav-error" role="status">{navError}</span>}<div className="top-actions"><button className="icon-btn notification-btn" aria-label="Notifications" onClick={() => navigate('/notifications')}><Bell size={19} />{unread > 0 && <i />}</button><div className="top-user"><div className="avatar">{name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</div><div><strong>{name}</strong><small>{String(user?.role || '').replace('_', ' ')}</small></div><ChevronDown size={16} /></div></div></header>
      <div className="page-wrap"><Outlet /></div>
    </main>
  </div>;
}

import { api } from '../api.js';
async function apiNotifications() { const { data } = await api.get('/notifications'); return data.data; }
