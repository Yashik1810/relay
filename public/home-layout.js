export function homeSections(team) {
  return { summary: 'Issue summary', resources: 'Resources', shortcuts: 'Work shortcuts',
    ...(team ? { cycles: 'Cycles', roster: 'Team members' } : { teams: 'Your teams' }) };
}

export function defaultHomeLayout(team) {
  return { title: '', message: '', order: Object.keys(homeSections(team)), hidden: [], ...(team ? {} : { landing: 'issues' }) };
}
