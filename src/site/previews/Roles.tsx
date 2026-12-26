import { Icon } from "../../ui/icons.tsx";
import { ROLES } from "../content/features.ts";

export const Roles = () => (
  <div className="scroll-x" tabIndex={0} role="region" aria-label="Who can do what">
    <table className="roles">
      <thead>
        <tr>
          <th>What they can do</th>
          {["Fan", "Scorer", "Admin", "Owner"].map((r) => (
            <th key={r}>{r}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ROLES.map((r) => (
          <tr key={r.what}>
            <th scope="row">{r.what}</th>
            {r.who.map((yes, i) => (
              <td key={i}>
                {yes ? <Icon name="check" /> : null}
                <span className="sr">{yes ? "Yes" : "No"}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
