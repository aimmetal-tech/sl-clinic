import { ClinicianPage } from '../features/clinician/ClinicianPage';
import { PatientPage } from '../features/patient/PatientPage';

export function App() {
  if (location.pathname === '/patient') return <PatientPage />;
  if (location.pathname === '/clinician' || location.pathname === '/') return <ClinicianPage />;
  return (
    <main className="welcome">
      <h1>页面不存在</h1>
      <a href="/clinician">打开医生工作台</a>
    </main>
  );
}
