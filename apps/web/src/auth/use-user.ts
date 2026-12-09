import type { User, UserManager } from "oidc-client-ts";
import { useEffect, useState } from "react";

// undefined while loading, null when signed out.
export function useUser(manager: UserManager): User | null | undefined {
  const [user, setUser] = useState<User | null>();

  useEffect(() => {
    const { events } = manager;
    const loaded = (next: User) => setUser(next);
    const unloaded = () => setUser(null);
    const expired = () => void manager.removeUser();
    events.addUserLoaded(loaded);
    events.addUserUnloaded(unloaded);
    events.addAccessTokenExpired(expired);
    void manager
      .getUser()
      .then((found) => setUser(found && !found.expired ? found : null));
    return () => {
      events.removeUserLoaded(loaded);
      events.removeUserUnloaded(unloaded);
      events.removeAccessTokenExpired(expired);
    };
  }, [manager]);

  return user;
}
