/** The week a day belongs to, as "2026-W49". Weeks start on Monday and belong to the year their Thursday is in. */
export function isoWeek(date: Date): string {
	const thursday = new Date(date);
	thursday.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
	const year = thursday.getUTCFullYear();
	const days = (thursday.getTime() - Date.UTC(year, 0, 1)) / 86_400_000;
	return `${year}-W${String(Math.floor(days / 7) + 1).padStart(2, "0")}`;
}
