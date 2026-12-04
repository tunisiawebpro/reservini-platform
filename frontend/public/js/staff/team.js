import { api } from "/js/core/api.js";
import { showToast } from "/js/core/ui.js";
import { loadRestaurantTheme } from "/js/core/restaurantTheme.js";

const params = new URLSearchParams(location.search);
const slug = params.get("slug") || "";
loadRestaurantTheme(slug).catch((err) => {
  if (err.status !== 401)
    console.error("Could not load restaurant theme.", err);
});

const rosterContainer = document.getElementById("rosterContainer");
const invitationsContainer = document.getElementById("invitationsContainer");
const inviteForm = document.getElementById("inviteForm");
const inviteResult = document.getElementById("inviteResult");
const error = document.getElementById("error");

async function loadTeam() {
  try {
    const [membersData, invitesData] = await Promise.all([
      api.get(`/restaurants/${encodeURIComponent(slug)}/team`),
      api.get(`/restaurants/${encodeURIComponent(slug)}/team/invitations`),
    ]);

    renderRoster(membersData.members || []);
    renderInvitations(invitesData.invitations || []);
  } catch (err) {
    error.textContent = err.message || "Failed to load team.";
    error.style.display = "block";
    showToast(err.message || "Failed to load team", "error");
  }
}

function renderRoster(members) {
  if (!members.length) {
    rosterContainer.innerHTML =
      '<div class="empty-state">No team members.</div>';
    return;
  }
  rosterContainer.innerHTML = members
    .map(
      (m) => `
    <div class="member-row">
      <div class="member-info">
        <div class="member-name">${escapeHtml(m.user_email || m.email || "—")}</div>
        <div class="member-role">${m.role || "—"}</div>
        ${m.active !== false ? '<div style="font-size:0.8rem; color:#10b981;">Active</div>' : '<div style="font-size:0.8rem; color:#dc2626;">Inactive</div>'}
      </div>
      <div class="member-actions">
        ${
          m.active !== false
            ? `
          <button class="btn btn-danger btn-small" data-call="deactivateMember" data-arg="${m.membershipId || m.id}">Deactivate</button>
        `
            : ""
        }
      </div>
    </div>
  `,
    )
    .join("");
}

function renderInvitations(invites) {
  if (!invites.length) {
    invitationsContainer.innerHTML =
      '<div class="empty-state">No pending invitations.</div>';
    return;
  }
  invitationsContainer.innerHTML = invites
    .map(
      (inv) => `
    <div class="invitation-row">
      <div>
        <div style="font-weight:600;">${escapeHtml(inv.email)}</div>
        <div style="font-size:0.85rem; color:#6b7280;">Role: ${inv.role || "—"} · Created ${formatDate(inv.created_at)}</div>
      </div>
      <button class="btn btn-danger btn-small" data-call="revokeInvitation" data-arg="${inv.id}">Revoke</button>
    </div>
  `,
    )
    .join("");
}

inviteForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("inviteEmail").value;
  const role = document.getElementById("inviteRole").value;
  try {
    const result = await api.post(
      `/restaurants/${encodeURIComponent(slug)}/team/invitations`,
      { email, role },
    );
    inviteResult.innerHTML = result.invited
      ? `<span style="color:#059669;">Invited. Share this token with the user: <code style="background:#f3f4f6; padding:0 0.25rem; border-radius:0.25rem;">${result.invitation.token}</code></span>`
      : '<span style="color:#059669;">Member already exists and was added to the team.</span>';
    inviteForm.reset();
    loadTeam();
  } catch (err) {
    inviteResult.innerHTML = `<span style="color:#dc2626;">${err.message || "Invite failed"}</span>`;
    showToast(err.message || "Invite failed", "error");
  }
});

window.deactivateMember = async (memberId) => {
  if (!confirm("Deactivate this team member?")) return;
  try {
    await api.patch(
      `/restaurants/${encodeURIComponent(slug)}/team/${memberId}`,
      { active: false },
    );
    showToast("Member deactivated", "success");
    loadTeam();
  } catch (err) {
    showToast(err.message || "Failed to deactivate member", "error");
  }
};

window.revokeInvitation = async (invitationId) => {
  if (!confirm("Revoke this invitation?")) return;
  try {
    await api.del(
      `/restaurants/${encodeURIComponent(slug)}/team/invitations/${invitationId}`,
    );
    showToast("Invitation revoked", "success");
    loadTeam();
  } catch (err) {
    showToast(err.message || "Failed to revoke invitation", "error");
  }
};

document.getElementById("logoutBtn").addEventListener("click", async (e) => {
  e.preventDefault();
  await api.post("/auth/logout");
  window.location.href = "/login.html";
});

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text ?? "";
  return div.innerHTML;
}

function formatDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString();
}

loadTeam();

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-call]");
  if (el) window[el.dataset.call](el.dataset.arg);
});
