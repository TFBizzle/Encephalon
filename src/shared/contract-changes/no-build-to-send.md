# A computer its home has no build for says so on the list

A device on the home's list may carry `noBuild: true` while it is connected on another version and its home has no build to bring it to its own: none of its own suits that computer's system, and its release source publishes none (`DeviceView.noBuild`, `src/shared/devices.ts`).
Devices and the update card then say to install the home's version on that computer by hand, and offer no update.
A view whose hello does not list this change is sent the device list without `noBuild`, since it reads a device strictly: it still offers Match, which the home refuses in the same words before anything is asked there.
