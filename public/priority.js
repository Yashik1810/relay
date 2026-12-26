export const priorityNames = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];

export function priorityIcon(priority) {
  const label = priorityNames[priority];
  const mark = priority === 1
    ? '<span class="priority-alert" aria-hidden="true">!</span>'
    : '<span class="priority-bars" aria-hidden="true"><i></i><i></i><i></i></span>';
  return `<span class="priority priority-${priority}" role="img" title="${label}" aria-label="${label}">${mark}</span>`;
}
