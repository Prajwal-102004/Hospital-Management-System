let beds = [];
let patients = [];
let reservations = JSON.parse(localStorage.getItem("reservations")) || [];

function saveData() {
    localStorage.setItem("patients", JSON.stringify(patients));
    localStorage.setItem("reservations", JSON.stringify(reservations));
}

// Safe display of user-entered text
function safeText(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function updateDashboard() {
    document.getElementById("totalBeds").innerText = beds.length;

    document.getElementById("availableBeds").innerText =
        beds.filter(bed => bed.status === "Available").length;

    document.getElementById("occupiedBeds").innerText =
        beds.filter(bed => bed.status === "Occupied").length;

    document.getElementById("reservedBeds").innerText =
        beds.filter(bed => bed.status === "Reserved").length;
}


function displayBeds() {
    const bedList = document.getElementById("bedList");
    bedList.innerHTML = "";

    beds.forEach(bed => {
        const row = document.createElement("tr");

        let action = "";

        if (bed.status === "Available") {
            action = `<button onclick="deleteBed('${safeText(bed.id)}')">
                Delete
            </button>`;
        } else {
            action = "In Use";
        }

        row.innerHTML = `
            <td>${safeText(bed.number)}</td>
            <td>${safeText(bed.ward)}</td>
            <td>${safeText(bed.status)}</td>
            <td>${action}</td>
        `;

        bedList.appendChild(row);
    });
}



document.getElementById("bedForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const number = document.getElementById("bedNumber").value.trim();
    const ward = document.getElementById("ward").value;

    if (!number || !ward) {
        alert("Please enter bed number and select ward!");
        return;
    }

    const exists = beds.some(
        bed => bed.number.toLowerCase() === number.toLowerCase()
    );

    if (exists) {
        alert("This bed number already exists!");
        return;
    }

    const { error } = await db
        .from("beds")
        .insert([{
            bed_number: number,
            ward: ward,
            status: "Available"
        }]);

    if (error) {
        alert("Error adding bed: " + error.message);
        return;
    }

    await loadBeds();

    this.reset();

    alert("Bed added successfully!");
});



async function deleteBed(id) {
    const bed = beds.find(bed => bed.id === id);

    if (!bed || bed.status !== "Available") {
        alert("Only available beds can be deleted!");
        return;
    }

    if (!confirm("Are you sure you want to delete this bed?")) {
        return;
    }

    const { error } = await db
        .from("beds")
        .delete()
        .eq("id", id);

    if (error) {
        alert("Error deleting bed: " + error.message);
        return;
    }

    await loadBeds();

    alert("Bed deleted successfully!");
}


function displayPatients() {
    const patientList = document.getElementById("patientList");
    patientList.innerHTML = "";

    patients.forEach(patient => {
        const row = document.createElement("tr");

        const action = patient.bedId
            ? `<button onclick="dischargePatient('${safeText(patient.id)}')">
                Discharge
               </button>`
            : `<button onclick="allocateBed('${safeText(patient.id)}')">
                Allocate Bed
               </button>`;

        const assignedBed = patient.bedId
            ? beds.find(bed => bed.id === patient.bedId)?.number || "Not assigned"
            : "Not assigned";

        row.innerHTML = `
            <td>${safeText(patient.patientCode)}</td>
            <td>${safeText(patient.name)}</td>
            <td>${safeText(patient.age)}</td>
            <td>${safeText(patient.phone)}</td>
            <td>${safeText(assignedBed)}</td>
            <td>${action}</td>
        `;

        patientList.appendChild(row);
    });
}

document.getElementById("patientForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const name = document.getElementById("patientName").value.trim();
    const age = Number(document.getElementById("patientAge").value);
    const phone = document.getElementById("patientPhone").value.trim();

    if (!name || age < 1 || age > 120 || !/^[0-9]{10}$/.test(phone)) {
        alert("Enter valid patient details!");
        return;
    }

    const { error } = await db.from("patients").insert([{
        patient_id: "P" + Date.now(),
        name,
        age,
        phone
    }]);

    if (error) {
        alert(error.message);
        return;
    }

    await loadPatients();
    this.reset();
    alert("Patient registered successfully!");
});




async function allocateBed(patientId) {
    const patient = patients.find(p => p.id === patientId);

    if (!patient || patient.bedId) {
        alert("Patient already has a bed or does not exist.");
        return;
    }

    const availableBeds = beds.filter(
        bed => bed.status === "Available"
    );

    if (availableBeds.length === 0) {
        alert("No available beds!");
        return;
    }

    const bedOptions = availableBeds
        .map(bed => `${bed.number} (${bed.ward})`)
        .join("\n");

    const selectedNumber = prompt(
        "Available Beds:\n" + bedOptions +
        "\nEnter bed number:"
    );

    if (selectedNumber === null) return;

    const selectedBed = availableBeds.find(
        bed => bed.number.toLowerCase() ===
        selectedNumber.trim().toLowerCase()
    );

    if (!selectedBed) {
        alert("Invalid bed number!");
        return;
    }

    // Save allocation in Supabase
    const { error: allocationError } = await db
        .from("allocations")
        .insert([{
            patient_id: patient.id,
            bed_id: selectedBed.id
        }]);

    if (allocationError) {
        alert("Allocation error: " + allocationError.message);
        return;
    }

    // Update bed status in Supabase
    const { error: bedError } = await db
        .from("beds")
        .update({ status: "Occupied" })
        .eq("id", selectedBed.id);

    if (bedError) {
        // Roll back the allocation if bed update fails
        await db
            .from("allocations")
            .delete()
            .eq("patient_id", patient.id)
            .eq("bed_id", selectedBed.id)
            .is("discharge_date", null);

        alert("Bed update error: " + bedError.message);
        return;
    }

    selectedBed.status = "Occupied";
    patient.bedId = selectedBed.id;

    refreshApp();

    alert("Bed allocated successfully!");
}

async function dischargePatient(patientId) {
    const patient = patients.find(p => p.id === patientId);

    if (!patient || !patient.bedId) {
        alert("No bed allocated to this patient.");
        return;
    }

    if (!confirm("Do you want to discharge this patient?")) {
        return;
    }

    // Find active allocation
    const { data: allocation, error: findError } = await db
        .from("allocations")
        .select("id, bed_id")
        .eq("patient_id", patient.id)
        .is("discharge_date", null)
        .maybeSingle();

    if (findError || !allocation) {
        alert("Could not find active allocation.");
        console.error(findError);
        return;
    }

    // Record discharge date
    const { error: dischargeError } = await db
        .from("allocations")
        .update({
            discharge_date: new Date().toISOString()
        })
        .eq("id", allocation.id);

    if (dischargeError) {
        alert("Discharge error: " + dischargeError.message);
        return;
    }

    // Make bed available again
    const { error: bedError } = await db
        .from("beds")
        .update({ status: "Available" })
        .eq("id", allocation.bed_id);

    if (bedError) {
        alert("Discharge recorded, but bed status update failed: " + bedError.message);
        console.error(bedError);
        return;
    }

    await loadBeds();
    await loadPatients();

    alert("Patient discharged successfully! Bed is now available.");
}


function displayReservations() {
    const reservationList = document.getElementById("reservationList");

    reservationList.innerHTML = "";

    reservations.forEach(reservation => {
        const row = document.createElement("tr");

        row.innerHTML = `
            <td>${safeText(reservation.name)}</td>
            <td>${safeText(reservation.bedNumber)}</td>
            <td>${safeText(reservation.date)}</td>
            <td>${safeText(reservation.status)}</td>
            <td>
                <button onclick="cancelReservation('${safeText(reservation.id)}')">
                    Cancel
                </button>
            </td>
        `;

        reservationList.appendChild(row);
    });
}

function updateReservationDropdown() {
    const dropdown = document.getElementById("reservationBed");

    dropdown.innerHTML = '<option value="">Select Available Bed</option>';

    beds.filter(bed => bed.status === "Available").forEach(bed => {
        const option = document.createElement("option");

        option.value = bed.id;
        option.textContent = `${bed.number} - ${bed.ward}`;

        dropdown.appendChild(option);
    });
}

document.getElementById("reservationForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const patientName = document.getElementById("reservationName").value.trim();
    const reservationDate = document.getElementById("reservationDate").value;
    const bedId = document.getElementById("reservationBed").value;

    if (!patientName || !reservationDate || !bedId) {
        alert("Please fill all reservation details!");
        return;
    }

    const { error } = await db.from("reservations").insert([{
        patient_name: patientName,
        bed_id: bedId,
        reservation_date: reservationDate,
        status: "Reserved"
    }]);

    if (error) {
        alert("Reservation error: " + error.message);
        return;
    }

    await loadReservations();

    this.reset();

    alert("Reservation saved successfully!");
});

function cancelReservation(reservationId) {
    const reservation = reservations.find(
        r => r.id === reservationId
    );

    if (!reservation) return;

    if (!confirm("Cancel this reservation?")) return;

    const bed = beds.find(b => b.id === reservation.bedId);

    if (bed && bed.status === "Reserved") {
        bed.status = "Available";
    }

    reservations = reservations.filter(
        r => r.id !== reservationId
    );

    saveData();
    refreshApp();

    alert("Reservation cancelled successfully!");
}

async function loadBeds() {
    const { data, error } = await db
        .from("beds")
        .select("*")
        .order("created_at", { ascending: false });

    if (error) {
        console.error("Error loading beds:", error.message);
        alert("Could not load beds: " + error.message);
        return;
    }

    beds = data.map(bed => ({
        id: bed.id,
        number: bed.bed_number,
        ward: bed.ward,
        status: bed.status
    }));

    refreshApp();
}
async function loadPatients() {
    const { data, error } = await db
        .from("patients")
        .select("*");

    if (error) {
        console.error("Error loading patients:", error.message);
        alert("Could not load patients: " + error.message);
        return;
    }

    const { data: allocations, error: allocationError } = await db
        .from("allocations")
        .select("patient_id, bed_id")
        .is("discharge_date", null);

    if (allocationError) {
        console.error("Error loading allocations:", allocationError.message);
        alert("Could not load allocations: " + allocationError.message);
        return;
    }

    patients = data.map(patient => {
        const activeAllocation = allocations.find(
            allocation => allocation.patient_id === patient.id
        );

        return {
            id: patient.id,
            patientCode: patient.patient_id,
            name: patient.name,
            age: patient.age,
            phone: patient.phone,
            bedId: activeAllocation ? activeAllocation.bed_id : null
        };
    });

    refreshApp();
}
async function loadReservations() {
    const { data, error } = await db
        .from("reservations")
        .select("*")
        .order("created_at", { ascending: false });

    if (error) {
        alert("Error loading reservations: " + error.message);
        return;
    }

    reservations = data.map(r => ({
        id: r.id,
        name: r.patient_name,
        bedId: r.bed_id,
        date: r.reservation_date,
        status: r.status
    }));

    refreshApp();
}

function refreshApp() {
    updateDashboard();
    displayBeds();
    displayPatients();
    displayReservations();
    updateReservationDropdown();
}

async function initializeApp() {
    await loadBeds();
    await loadPatients();
    await loadReservations();
}

initializeApp();