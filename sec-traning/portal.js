'use strict';
// Old bookmarks keep their SEC detail page inside the main site's navigation.
location.replace(window.SEH_secTraining.legacyEntryUrl(location.hash.slice(1) || '/'));
