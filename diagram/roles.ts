// The icon of each kind of part.

import {
	ArchiveIcon,
	BuildIcon,
	ComputerIcon,
	LayersIcon,
	PersonIcon,
	PlugConnectIcon,
	PublicIcon,
	SettingsIcon,
} from "@earendil-works/pi-roam/v1/web";
import type { Component } from "./shape.ts";

export const ROLE_ICON: Record<Component["role"], typeof PersonIcon> = {
	user: PersonIcon,
	ui: ComputerIcon,
	api: PlugConnectIcon,
	service: SettingsIcon,
	worker: BuildIcon,
	queue: LayersIcon,
	store: ArchiveIcon,
	external: PublicIcon,
};
