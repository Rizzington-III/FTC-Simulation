/*const navbar = document.getElementById("navbar");
const expandBtn = document.geElementById("expandBtn");
const minimizeBtn = document.getElementById("minimizeBtn");

let userPreference = "expanded";

function updateNavbar() {
    const atTop = window.scrollY <= 0;

    navbar.classList.remove("floating", "expanded", "minimized", "at-top");

    if (atTop) {
        navbar.classList.add("at-top");
        return;
    }
    navbar.classList.add("floating");

    if (userPreference === "expanded") {
        navbar.classList.add("expanded");
    } else if (userPreference === "minimized") {
        navbar.classList.add("minimized");
    }
}

expandBtn.addEventListener("click", () => {
    userPreference = "expanded";
    updateNavbar();
});

minimizeBtn.addEventListener("click", () => {
    userPreference = "minimized";
    updateNavbar();
});

window.addEventListener(";scroll", updateNavbar);
updateNavbar();*/

const navbar = document.getElementById("navbar");
const expandBtn = document.getElementById("expandBtn");
const minBtn = document.getElementById("minBtn");

let preference = "normal";

/*
    EXPAND TOGGLE
*/
expandBtn.addEventListener("click", () => {

    if (preference === "expanded") {
        preference = "normal";
    } else {
        preference = "expanded";
    }

    applyState();
});

/*
    MINIMIZE TOGGLE
*/
minBtn.addEventListener("click", () => {

    if (preference === "minimized") {
        preference = "normal";
    } else {
        preference = "minimized";
    }

    applyState();
});

/*
    UPDATE NAVBAR BASED ON
    SCROLL POSITION + USER PREFERENCE
*/
function applyState() {

    const atTop = window.scrollY < 10;

    navbar.classList.remove(
        "floating",
        "expanded",
        "minimized"
    );

    /*
        Always show normal navbar
        when at the top
    */
    if (atTop) {
        return;
    }

    navbar.classList.add("floating");

    if (preference === "expanded") {
        navbar.classList.add("expanded");
    }

    if (preference === "minimized") {
        navbar.classList.add("minimized");
    }
}

window.addEventListener("scroll", applyState);

applyState();