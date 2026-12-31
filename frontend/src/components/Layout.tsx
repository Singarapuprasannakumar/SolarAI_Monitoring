import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  Bell,
  Box,
  Cpu,
  History,
  LayoutDashboard,
  Menu,
  ScanSearch,
  Settings,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../api';

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/inspection', label: 'AI Fault Classification', icon: ScanSearch },
  { to: '/performance', label: 'Performance Monitoring', icon: Activity },
  { to: '/3d-view', label: '3D View', icon: Box },
  { to: '/history', label: 'History', icon: History },
  { to: '/alerts', label: 'Alerts & Recommendations', icon: Bell },
  { to: '/maintenance', label: 'Maintenance', icon: Wrench },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [backendState, setBackendState] = useState<{ online: boolean; modelsLoaded: boolean; device: string }>({
    online: false,
    modelsLoaded: false,
    device: 'unknown',
  });

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const h = await api.getHealth();
        if (active) {
          setBackendState({ online: true, modelsLoaded: h.models_loaded, device: h.device });
        }
      } catch {
        if (active) {
          setBackendState({ online: false, modelsLoaded: false, device: 'offline' });
        }
      }
    };
    poll();
    const id = window.setInterval(poll, 15000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  return (
    <div className="min-h-screen solar-shell text-[#F4F7FA] flex">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#071A2B]/80 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 h-screen solar-sidebar border-r border-[#38536B]/70 flex flex-col shrink-0 transform transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-[#38536B]/60 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FFC928] to-[#FFB000] flex items-center justify-center shadow-lg shadow-[#FFB000]/20">
              <Sun className="w-5 h-5 text-[#071A2B]" />
            </div>
            <div>
              <div className="font-bold tracking-tight text-[#F4F7FA] leading-tight">IMPECCABLE</div>
              <div className="text-[11px] text-[#B8C7D9] font-medium">Solar AI Intelligence</div>
            </div>
          </div>
          <button
            className="lg:hidden text-[#B8C7D9] hover:text-[#F4F7FA]"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors border ${
                  isActive
                    ? 'solar-nav-active'
                    : 'text-[#F4F7FA] hover:text-[#F4F7FA] hover:bg-[#163750] border-transparent [&>svg]:text-[#B8C7D9]'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-[#38536B]/50">
          <div className="rounded-xl bg-[#071A2B]/80 backdrop-blur-sm border border-[#38536B]/80 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#B8C7D9] flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#FFB000]" /> AI Backend
              </span>
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  backendState.online && backendState.modelsLoaded
                    ? 'text-emerald-400'
                    : backendState.online
                    ? 'text-[#FFC928]'
                    : 'text-rose-400'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    backendState.online && backendState.modelsLoaded
                      ? 'bg-emerald-400'
                      : backendState.online
                      ? 'bg-[#FFB000]'
                      : 'bg-rose-400'
                  }`}
                />
                {backendState.online
                  ? backendState.modelsLoaded
                    ? 'Models Ready'
                    : 'Degraded'
                  : 'Offline'}
              </span>
            </div>
            <div className="text-[11px] text-[#8296AA]">
              Device: <span className="text-[#F4F7FA] font-mono">{backendState.device}</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 lg:px-8 border-b border-[#38536B]/70 solar-header backdrop-blur flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              className="lg:hidden p-2 rounded-lg text-[#F4F7FA] hover:bg-[#163750]"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#FFC928] bg-[#0B2238]/85 border border-[#D18A13] px-2.5 py-1 rounded-full">
              <span>SIMULATED TELEMETRY</span>
              <span className="text-[#8296AA]">|</span>
              <span className="text-[#FFC928]">Vision Models: Real Trained Checkpoints</span>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-[#B8C7D9]">
            <span className="hidden md:inline">InceptionV3 + IncepViT</span>
            <a
              href="http://127.0.0.1:8000/docs"
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded-md bg-gradient-to-r from-[#FFB000] to-[#F97316] hover:from-[#FFC928] hover:to-[#FF8B2E] text-[#071A2B] font-semibold border border-[#FFC928]/60 transition-colors"
            >
              API Docs
            </a>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
