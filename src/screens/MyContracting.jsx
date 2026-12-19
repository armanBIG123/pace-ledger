// Contracting, for people without activity tools (Manage Team): the first
// screen they see. Any MegaPhone announcement, then their licensing steps,
// the producer agreement and the contracting form (the same as Growth →
// Licensing for everyone else). In a solar system that doesn't contract
// through BIG (Elite Financial Services): the steps, with their manager's
// contracting link instead of BIG's agreement.
import { PageHead } from '../components/ui.jsx';
import { AnnouncementToday } from '../components/announcements.jsx';
import { LicensingBody } from './Milestones.jsx';
import { carriersFor, contractingInApp } from '../licensing.js';
import { AgentDocuments } from '../components/AgentDocuments.jsx';

export function MyContractingBody({ user }) {
  return (
    <div className="tr-my-contracting">
      <PageHead title="Contracting" sub={contractingInApp() ? 'Your licensing, producer agreement and contracting, in one place.' : 'Your licensing and contracting steps, in one place.'} />
      <AnnouncementToday user={user} />
      <LicensingBody user={user} />
      {user.tools && user.tools.guides ? (
        <section className="tr-card tr-my-docs" aria-labelledby="tr-my-docs-h">
          <h2 className="tr-h3" id="tr-my-docs-h">Your documents</h2>
          <p className="tr-note" style={{ marginTop: 0 }}>Add your E&O and AML certificates and your license here, and find anything the contracting team shares with you. Only you and the contracting team see them.</p>
          <AgentDocuments userId={user.id} me={user.id} carriers={carriersFor(null) || []} />
        </section>
      ) : null}
    </div>
  );
}
