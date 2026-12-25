import { useMemo } from 'react';
import { useDirectory } from '../../offline/DirectoryProvider';
import { isWalkInPlate } from './customerApi';
import type { Person } from './CustomerRow';

/** Every saved customer once, with all their plates: the latest to come first. */
export function usePeople(): Person[] {
  const { entries } = useDirectory();
  return useMemo(() => {
    const byId = new Map<string, Person>();
    for (const e of entries) {
      // Saved only on this phone so far: there's no page to open yet.
      if (e.customerId.startsWith('local:')) continue;
      const p = byId.get(e.customerId) ?? {
        id: e.customerId,
        name: e.customerName,
        phone: e.customerPhone,
        plates: [],
        typeId: e.vehicleTypeId,
        visits: 0,
        last: null,
        find: '',
      };
      if (!isWalkInPlate(e.registrationNumber)) p.plates.push(e.registrationNumber);
      p.visits = Math.max(p.visits, e.visitCount);
      if (e.lastVisit && (!p.last || e.lastVisit > p.last)) {
        p.last = e.lastVisit;
        p.typeId = e.vehicleTypeId;
      }
      byId.set(e.customerId, p);
    }
    const all = [...byId.values()].sort(
      (a, b) => (b.last ?? '').localeCompare(a.last ?? '') || a.name.localeCompare(b.name),
    );
    for (const p of all) p.find = [p.name, p.phone ?? '', ...p.plates].join(' ').toLowerCase();
    return all;
  }, [entries]);
}

/** Those a name, mobile or part of a plate ("1234", "AP 39 AB") finds. */
export function findPeople(people: readonly Person[], query: string): Person[] {
  const q = query.trim().toLowerCase();
  const tight = q.replace(/[\s-]+/g, '');
  return q ? people.filter((p) => p.find.includes(q) || (tight !== '' && p.find.includes(tight))) : [...people];
}
