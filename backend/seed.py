"""
Idempotent fictional development seed data and non-destructive legacy Excel sync.
Fictional development accounts use role-scoped demo credentials clearly labeled for local dev/viva.
"""

import os
from datetime import date, datetime, timedelta, timezone
from sqlalchemy.orm import Session

from config import REGISTRATIONS_XLSX_PATH
from db_models import (
    AdherenceRecord,
    ApplicationSetting,
    CampDepartment,
    CheckIn,
    Consultation,
    HealthCamp,
    InventoryBatch,
    InventoryTransaction,
    MedicationSchedule,
    MedicineCatalog,
    PatientProfile,
    Permission,
    Prescription,
    PrescriptionMedicine,
    QueueToken,
    Registration,
    Role,
    RolePermission,
    ScheduledDose,
    StaffAssignment,
    User,
)
from security import generate_signed_qr_token, hash_password


DEMO_PASSWORD = os.getenv("DEMO_DEV_PASSWORD", "CampPulse@Demo2026")


ROLE_DEFINITIONS = [
    ("ADMIN", "Health camp management, QR check-in & queue coordination, RPA monitoring, exception recovery, analytics, reports, user governance"),
    ("DOCTOR", "Consultations, diagnoses, digital prescriptions, clinical Rx verification gate, pharmacy inventory & dispensing"),
    ("PATIENT", "Self/family camp registration, signed QR passes, prescription vault, medicine guidance, medication schedules & adherence"),
]


VERIFIED_MEDICINES_SEED = [
    {
        "brand_name": "Dolo-650",
        "generic_name": "Paracetamol (Acetaminophen)",
        "active_ingredient": "Paracetamol 650 mg",
        "strength": "650 mg",
        "dosage_form": "Tablet",
        "category": "Analgesic & Antipyretic",
        "rxnorm_cui": "161",
        "general_uses_en": "Commonly used for mild-to-moderate fever reduction and relief from headaches, body aches, or general pain.",
        "general_uses_hi": "यह दवा सामान्य बुखार को कम करने और सिरदर्द या शरीर दर्द में राहत के लिए उपयोग की जाती है।",
        "how_it_works_en": "Works in the central nervous system to reduce pain signals and reset the body's temperature-regulating center.",
        "how_it_works_hi": "यह शरीर के तापमान को नियंत्रित करने वाले केंद्र पर असर करके बुखार और दर्द के संकेतों को कम करती है।",
        "common_side_effects_en": "Generally well tolerated at prescribed doses; occasional nausea or mild stomach upset.",
        "common_side_effects_hi": "निर्धारित खुराक में आमतौर पर सुरक्षित है; कभी-कभी हल्की मतली या पेट खराब हो सकता है।",
        "precautions_en": "Do not exceed the doctor's daily dose or combine multiple paracetamol-containing medicines due to liver risk.",
        "precautions_hi": "डॉक्टर द्वारा बताई गई अधिकतम दैनिक खुराक से अधिक न लें और लिवर सुरक्षा के लिए अन्य पैरासिटामोल दवाओं के साथ न मिलाएं।",
        "storage_instructions_en": "Store below 30°C in a dry place away from moisture and sunlight.",
        "storage_instructions_hi": "नमी और धूप से दूर 30°C से कम सूखे स्थान पर रखें।",
        "source_name": "WHO Model Formulary / openFDA Acetaminophen Reference",
        "unit_price": 2.1,
    },
    {
        "brand_name": "Glycomet-500",
        "generic_name": "Metformin Hydrochloride",
        "active_ingredient": "Metformin HCl 500 mg",
        "strength": "500 mg",
        "dosage_form": "Tablet",
        "category": "Oral Antidiabetic (Biguanide)",
        "rxnorm_cui": "6809",
        "general_uses_en": "Generally prescribed to help control high blood sugar levels in adults with Type 2 diabetes alongside diet and exercise.",
        "general_uses_hi": "यह टाइप-2 डायबिटीज में ब्लड शुगर को नियंत्रित रखने के लिए आहार और व्यायाम के साथ उपयोग की जाती है।",
        "how_it_works_en": "Reduces excess glucose release by the liver and improves how the body responds to natural insulin.",
        "how_it_works_hi": "यह लिवर से अतिरिक्त ग्लूकोज बनने को कम करती है और शरीर की इंसुलिन संवेदनशीलता बढ़ाती है।",
        "common_side_effects_en": "Mild stomach upset, metallic taste, nausea, or loose stools especially when first started (taking after meals helps).",
        "common_side_effects_hi": "शुरुआत में पेट में हल्की गड़बड़ी, जी मिचलाना या दस्त हो सकते हैं (भोजन के बाद लेने से आराम मिलता है)।",
        "precautions_en": "Take consistently as advised by your doctor; inform your clinician before contrast scans or if severe kidney issues exist.",
        "precautions_hi": "डॉक्टर की सलाह अनुसार नियमित लें; किडनी समस्या या किसी विशेष जांच से पहले डॉक्टर को अवश्य बताएं।",
        "storage_instructions_en": "Keep tightly sealed at room temperature (15°C–25°C) away from children.",
        "storage_instructions_hi": "बच्चों की पहुंच से दूर कमरे के तापमान (15°C–25°C) पर बंद डिब्बे में रखें।",
        "source_name": "RxNorm CUI 6809 / openFDA Metformin Label Reference",
        "unit_price": 1.8,
    },
    {
        "brand_name": "Amlopres-5",
        "generic_name": "Amlodipine Besylate",
        "active_ingredient": "Amlodipine 5 mg",
        "strength": "5 mg",
        "dosage_form": "Tablet",
        "category": "Antihypertensive (Calcium Channel Blocker)",
        "rxnorm_cui": "17767",
        "general_uses_en": "Commonly used to help manage high blood pressure (hypertension) and certain types of chest pain (angina).",
        "general_uses_hi": "यह उच्च रक्तचाप (हाई बीपी) को नियंत्रित रखने के लिए सामान्य रूप से उपयोग की जाती है।",
        "how_it_works_en": "Relaxes and widens blood vessels so blood flows smoothly and the heart pumps with less strain.",
        "how_it_works_hi": "यह रक्त वाहिकाओं को आराम देकर चौड़ा करती है जिससे रक्त प्रवाह आसान होता है और हृदय पर दबाव कम होता है।",
        "common_side_effects_en": "Mild ankle or foot swelling, flushing, dizziness when standing quickly, or mild tiredness.",
        "common_side_effects_hi": "टखनों में हल्की सूजन, चक्कर आना (विशेषकर अचानक खड़े होने पर), या हल्की थकान हो सकती है।",
        "precautions_en": "Do not stop blood pressure medicines suddenly without consulting your doctor; monitor BP periodically.",
        "precautions_hi": "डॉक्टर से परामर्श किए बिना अचानक बीपी की दवा बंद न करें और समय-समय पर बीपी जांच कराते रहें।",
        "storage_instructions_en": "Store in a cool, dry blister pack below 25°C.",
        "storage_instructions_hi": "25°C से कम ठंडे और सूखे स्थान पर मूल पैक में रखें।",
        "source_name": "RxNorm CUI 17767 / DailyMed Amlodipine Reference",
        "unit_price": 2.6,
    },
    {
        "brand_name": "Telma-40",
        "generic_name": "Telmisartan",
        "active_ingredient": "Telmisartan 40 mg",
        "strength": "40 mg",
        "dosage_form": "Tablet",
        "category": "Antihypertensive (ARB)",
        "rxnorm_cui": "73494",
        "general_uses_en": "Used in adults to lower elevated blood pressure and protect cardiovascular health under medical supervision.",
        "general_uses_hi": "यह वयस्कों में बढ़े हुए ब्लड प्रेशर को नियंत्रित करने और हृदय सुरक्षा के लिए दी जाती है।",
        "how_it_works_en": "Blocks angiotensin II receptors to prevent blood vessel constriction, helping blood pressure stay balanced.",
        "how_it_works_hi": "यह रक्त नलिकाओं को सिकोड़ने वाले हार्मोन को रोकती है, जिससे बीपी संतुलित रहता है।",
        "common_side_effects_en": "Occasional dizziness, backache, or mild fatigue.",
        "common_side_effects_hi": "कभी-कभी हल्का चक्कर, पीठ दर्द या थकान महसूस हो सकती है।",
        "precautions_en": "Avoid during pregnancy; discuss potassium supplements and kidney function checks with your physician.",
        "precautions_hi": "गर्भावस्था में इसका उपयोग न करें; किडनी और पोटैशियम जांच के बारे में डॉक्टर से सलाह लें।",
        "storage_instructions_en": "Keep inside original moisture-barrier foil until just before taking.",
        "storage_instructions_hi": "दवा लेने से ठीक पहले ही एल्युमिनियम स्ट्रिप से निकालें।",
        "source_name": "RxNorm CUI 73494 / openFDA Telmisartan Reference",
        "unit_price": 6.5,
    },
    {
        "brand_name": "Pan-40",
        "generic_name": "Pantoprazole Sodium",
        "active_ingredient": "Pantoprazole 40 mg",
        "strength": "40 mg",
        "dosage_form": "Gastro-resistant Tablet",
        "category": "Proton Pump Inhibitor (Antacid)",
        "rxnorm_cui": "40790",
        "general_uses_en": "Generally used to relieve acid reflux, heartburn, gastritis, and stomach acid irritation.",
        "general_uses_hi": "यह एसिडिटी, सीने की जलन और पेट में अधिक एसिड बनने से राहत के लिए दी जाती है।",
        "how_it_works_en": "Calms acid-producing pumps in the stomach lining, usually taken before breakfast.",
        "how_it_works_hi": "यह पेट की परत में एसिड बनाने वाले पंप की गतिविधि को कम करती है; इसे आमतौर पर नाश्ते से पहले लिया जाता है।",
        "common_side_effects_en": "Mild headache, bloating, or occasional stomach discomfort.",
        "common_side_effects_hi": "हल्का सिरदर्द, गैस या पेट में हल्का भारीपन हो सकता है।",
        "precautions_en": "Swallow whole with water before meals; do not crush gastro-resistant tablets.",
        "precautions_hi": "भोजन से पहले पानी के साथ पूरा निगलें; टैबलेट को तोड़ें या चबाएं नहीं।",
        "storage_instructions_en": "Store at room temperature protected from moisture.",
        "storage_instructions_hi": "कमरे के तापमान पर नमी से बचाकर रखें।",
        "source_name": "RxNorm CUI 40790 / openFDA Pantoprazole Reference",
        "unit_price": 5.2,
    },
    {
        "brand_name": "Moxikind-500",
        "generic_name": "Amoxicillin",
        "active_ingredient": "Amoxicillin Trihydrate 500 mg",
        "strength": "500 mg",
        "dosage_form": "Capsule",
        "category": "Penicillin Antibiotic",
        "rxnorm_cui": "723",
        "general_uses_en": "An antibiotic used strictly under physician prescription for susceptible bacterial infections.",
        "general_uses_hi": "यह एक एंटीबायोटिक है जो डॉक्टर के परामर्श पर बैक्टीरियल संक्रमण के इलाज में दी जाती है।",
        "how_it_works_en": "Prevents targeted bacteria from forming protective cell walls, helping clear infection.",
        "how_it_works_hi": "यह बैक्टीरिया की सुरक्षा परत बनने से रोककर संक्रमण को समाप्त करने में मदद करती है।",
        "common_side_effects_en": "Mild diarrhea, nausea, or allergic skin rash in sensitive individuals.",
        "common_side_effects_hi": "हल्का दस्त, मतली, या एलर्जी वाले लोगों में त्वचा पर दाने हो सकते हैं।",
        "precautions_en": "Report penicillin allergies immediately. Complete the prescribed course as advised by your doctor.",
        "precautions_hi": "पेनिसिलिन एलर्जी हो तो तुरंत डॉक्टर को बताएं। डॉक्टर द्वारा बताया पूरा कोर्स समय पर पूरा करें।",
        "storage_instructions_en": "Store in a cool, dry place below 25°C.",
        "storage_instructions_hi": "25°C से कम ठंडे और सूखे स्थान पर रखें।",
        "source_name": "RxNorm CUI 723 / openFDA Amoxicillin Reference",
        "unit_price": 4.8,
    },
    {
        "brand_name": "Okacet-10",
        "generic_name": "Cetirizine Hydrochloride",
        "active_ingredient": "Cetirizine 10 mg",
        "strength": "10 mg",
        "dosage_form": "Tablet",
        "category": "Antihistamine (Allergy Relief)",
        "rxnorm_cui": "20610",
        "general_uses_en": "Commonly used for seasonal sneezing, runny nose, itchy eyes, or mild allergic skin hives.",
        "general_uses_hi": "यह एलर्जी, छींक, नाक बहना, खुजली या पित्ती जैसी समस्याओं में राहत के लिए उपयोग होती है।",
        "how_it_works_en": "Blocks histamine receptors responsible for allergy itching and nasal irritation.",
        "how_it_works_hi": "यह शरीर में एलर्जी पैदा करने वाले हिस्टामाइन के असर को रोकती है।",
        "common_side_effects_en": "Mild drowsiness or dry mouth in some patients.",
        "common_side_effects_hi": "कुछ लोगों को हल्की नींद या मुंह सूखने का अनुभव हो सकता है।",
        "precautions_en": "Use caution before driving or operating machinery if drowsiness occurs.",
        "precautions_hi": "यदि नींद महसूस हो तो वाहन चलाने या भारी मशीन पर काम करने में सावधानी रखें।",
        "storage_instructions_en": "Store below 30°C away from heat.",
        "storage_instructions_hi": "गर्मी से दूर 30°C से कम तापमान पर रखें।",
        "source_name": "RxNorm CUI 20610 / openFDA Cetirizine Reference",
        "unit_price": 1.5,
    },
    {
        "brand_name": "Atorva-10",
        "generic_name": "Atorvastatin Calcium",
        "active_ingredient": "Atorvastatin 10 mg",
        "strength": "10 mg",
        "dosage_form": "Tablet",
        "category": "Lipid Lowering (Statin)",
        "rxnorm_cui": "83367",
        "general_uses_en": "Used alongside dietary care to manage cholesterol levels and lower long-term cardiovascular risk.",
        "general_uses_hi": "यह कोलेस्ट्रॉल को संतुलित रखने और हृदय स्वास्थ्य की सुरक्षा के लिए डॉक्टर की सलाह से दी जाती है।",
        "how_it_works_en": "Reduces cholesterol production in the liver and helps clear LDL cholesterol from the bloodstream.",
        "how_it_works_hi": "यह लिवर में कोलेस्ट्रॉल बनने की प्रक्रिया को धीमा करती है और खराब कोलेस्ट्रॉल कम करती है।",
        "common_side_effects_en": "Mild muscle aches, joint discomfort, or occasional digestive upset.",
        "common_side_effects_hi": "कभी-कभी मांसपेशियों में हल्का दर्द या पाचन संबंधी हल्की परेशानी हो सकती है।",
        "precautions_en": "Inform your doctor immediately if unexplained muscle pain or weakness develops.",
        "precautions_hi": "अचानक मांसपेशियों में तेज दर्द या कमजोरी हो तो तुरंत डॉक्टर से संपर्क करें।",
        "storage_instructions_en": "Store at room temperature below 25°C.",
        "storage_instructions_hi": "25°C से कम कमरे के तापमान पर रखें।",
        "source_name": "RxNorm CUI 83367 / DailyMed Atorvastatin Reference",
        "unit_price": 5.0,
    },
    {
        "brand_name": "Amoxyclav-625",
        "generic_name": "Amoxicillin + Clavulanic Acid",
        "active_ingredient": "Amoxicillin 500 mg + Clavulanate 125 mg",
        "strength": "625 mg",
        "dosage_form": "Tablet",
        "category": "Broad-Spectrum Antibiotic",
        "rxnorm_cui": "617993",
        "general_uses_en": "Used under physician guidance to treat susceptible bacterial respiratory, ear, sinus, or skin infections.",
        "general_uses_hi": "यह डॉक्टर की सलाह से श्वसन, साइनस, कान या त्वचा के बैक्टीरियल संक्रमण के इलाज में उपयोग होती है।",
        "how_it_works_en": "Amoxicillin stops bacterial cell wall synthesis while clavulanic acid prevents bacteria from breaking down the antibiotic.",
        "how_it_works_hi": "एमोक्सिसिलिन बैक्टीरिया को नष्ट करती है और क्लैवुलेनिक एसिड दवा के असर को सुरक्षित रखता है।",
        "common_side_effects_en": "Mild diarrhea, nausea, stomach upset, or occasional skin rash.",
        "common_side_effects_hi": "हल्का दस्त, मतली, पेट खराब होना या त्वचा पर दाने हो सकते हैं।",
        "precautions_en": "Take at the start of a meal to ease stomach upset. Avoid if allergic to penicillin antibiotics; finish the prescribed course.",
        "precautions_hi": "पेट की सुरक्षा के लिए भोजन की शुरुआत में लें। पेनिसिलिन एलर्जी हो तो न लें और पूरा कोर्स समय पर पूरा करें।",
        "storage_instructions_en": "Keep sealed in dry foil below 25°C.",
        "storage_instructions_hi": "25°C से कम सूखे स्थान पर बंद स्ट्रिप में रखें।",
        "source_name": "RxNorm CUI 617993 / openFDA Amoxicillin-Clavulanate Reference",
        "unit_price": 16.0,
    },
    {
        "brand_name": "Azithral-500",
        "generic_name": "Azithromycin",
        "active_ingredient": "Azithromycin 500 mg",
        "strength": "500 mg",
        "dosage_form": "Tablet",
        "category": "Macrolide Antibiotic",
        "rxnorm_cui": "18631",
        "general_uses_en": "Prescribed short-course antibiotic for bacterial respiratory tract, throat, or chest infections.",
        "general_uses_hi": "यह गले, छाती और श्वसन तंत्र के बैक्टीरियल संक्रमण के लिए छोटे कोर्स में दी जाने वाली एंटीबायोटिक है।",
        "how_it_works_en": "Stops targeted bacteria from producing proteins needed to grow and multiply.",
        "how_it_works_hi": "यह बैक्टीरिया को बढ़ने के लिए आवश्यक प्रोटीन बनाने से रोकती है।",
        "common_side_effects_en": "Mild stomach cramping, nausea, or loose stools.",
        "common_side_effects_hi": "पेट में हल्का ऐंठन, मतली या ढीले दस्त हो सकते हैं।",
        "precautions_en": "Take at the same time each day. Inform your doctor if you have heart rhythm conditions or take blood thinners.",
        "precautions_hi": "प्रतिदिन एक ही समय पर लें। हृदय गति या खून पतला करने की दवाओं के बारे में डॉक्टर को बताएं।",
        "storage_instructions_en": "Store below 30°C in a dry place.",
        "storage_instructions_hi": "30°C से कम सूखे स्थान पर रखें।",
        "source_name": "RxNorm CUI 18631 / openFDA Azithromycin Label Reference",
        "unit_price": 22.0,
    },
    {
        "brand_name": "Omez-20",
        "generic_name": "Omeprazole",
        "active_ingredient": "Omeprazole 20 mg",
        "strength": "20 mg",
        "dosage_form": "Capsule",
        "category": "Proton Pump Inhibitor (Antacid)",
        "rxnorm_cui": "7646",
        "general_uses_en": "Commonly used to manage acid reflux, indigestion, peptic ulcers, and heartburn.",
        "general_uses_hi": "यह एसिडिटी, सीने में जलन, अपच और पेट के अल्सर में राहत के लिए उपयोग की जाती है।",
        "how_it_works_en": "Reduces acid secretion in the stomach lining.",
        "how_it_works_hi": "यह पेट में अधिक एसिड बनने की प्रक्रिया को कम करती है।",
        "common_side_effects_en": "Occasional headache, gas, or mild abdominal discomfort.",
        "common_side_effects_hi": "कभी-कभी हल्का सिरदर्द, गैस या पेट में हल्का असहजपन हो सकता है।",
        "precautions_en": "Take 30–60 minutes before breakfast. Swallow capsule whole; do not crush or chew.",
        "precautions_hi": "नाश्ते से 30–60 मिनट पहले पानी के साथ पूरा निगलें; कैप्सूल को खोलें या चबाएं नहीं।",
        "storage_instructions_en": "Protect from heat and moisture below 25°C.",
        "storage_instructions_hi": "गर्मी और नमी से बचाकर 25°C से कम तापमान पर रखें।",
        "source_name": "RxNorm CUI 7646 / DailyMed Omeprazole Reference",
        "unit_price": 3.5,
    },
    {
        "brand_name": "Brufen-400",
        "generic_name": "Ibuprofen",
        "active_ingredient": "Ibuprofen 400 mg",
        "strength": "400 mg",
        "dosage_form": "Tablet",
        "category": "NSAID Pain & Inflammation Relief",
        "rxnorm_cui": "5640",
        "general_uses_en": "Used for temporary relief of musculoskeletal pain, toothache, joint soreness, or fever.",
        "general_uses_hi": "यह मांसपेशियों, जोड़ों के दर्द, दांत दर्द या बुखार में अस्थायी राहत के लिए दी जाती है।",
        "how_it_works_en": "Blocks inflammatory chemical messengers (prostaglandins) at pain and swelling sites.",
        "how_it_works_hi": "यह शरीर में दर्द और सूजन पैदा करने वाले रसायनों को कम करती है।",
        "common_side_effects_en": "Stomach irritation, heartburn, or mild nausea if taken on an empty stomach.",
        "common_side_effects_hi": "खाली पेट लेने पर पेट में जलन, एसिडिटी या मतली हो सकती है।",
        "precautions_en": "Always take with or after food. Avoid if you have stomach ulcers, severe kidney disease, or aspirin/NSAID allergy.",
        "precautions_hi": "हमेशा भोजन के साथ या बाद में लें। पेट के अल्सर, किडनी रोग या दर्द निवारक एलर्जी हो तो डॉक्टर से पूछें।",
        "storage_instructions_en": "Store at room temperature below 30°C.",
        "storage_instructions_hi": "30°C से कम कमरे के तापमान पर रखें।",
        "source_name": "RxNorm CUI 5640 / WHO Model Formulary Ibuprofen Reference",
        "unit_price": 2.4,
    },
]


def seed_platform_data(db: Session) -> dict:
    """
    Idempotently seed roles, fictional demo users, camps, verified medicines,
    inventory batches, and baseline demo clinical/adherence workflows.
    Never overwrites existing production/user data.
    """
    # 1. Roles
    for role_name, desc in ROLE_DEFINITIONS:
        if not db.query(Role).filter(Role.name == role_name).first():
            db.add(Role(name=role_name, description=desc))

    # 2. Fictional Demo Accounts (3 Consolidated Roles: ADMIN, DOCTOR, PATIENT)
    demo_accounts = [
        ("admin@camppulse.demo", "Meera Kulkarni (Camp & RPA Admin)", "9800000001", "ADMIN", None),
        ("doctor@camppulse.demo", "Dr. Aarav Verma", "9800000004", "DOCTOR", "MBBS, MD - General Medicine"),
        ("patient@camppulse.demo", "Ananya Sharma", "9800000010", "PATIENT", None),
    ]
    users_by_email: dict[str, User] = {}
    for email, name, phone, role, spec in demo_accounts:
        user = db.query(User).filter(User.email == email).first()
        if not user:
            user = User(
                email=email,
                full_name=name,
                phone=phone,
                password_hash=hash_password(DEMO_PASSWORD),
                role_name=role,
                specialty=spec,
                is_active=True,
                is_demo_seed=True,
            )
            db.add(user)
            db.flush()
        users_by_email[email] = user

    # 3. Demo Patient Profiles
    patient1_user = users_by_email["patient@camppulse.demo"]

    p1 = db.query(PatientProfile).filter(PatientProfile.patient_uid == "PAT-DEMO-001").first()
    if not p1:
        p1 = PatientProfile(
            patient_uid="PAT-DEMO-001",
            owner_user_id=patient1_user.id,
            full_name="Ananya Sharma",
            age=34,
            gender="Female",
            mobile_number="9800000010",
            address="Civil Lines, Sector 4, Lucknow",
            relationship_to_owner="SELF",
            blood_group="B+",
            allergies="None reported",
            is_demo_seed=True,
        )
        db.add(p1)

    p1_parent = db.query(PatientProfile).filter(PatientProfile.patient_uid == "PAT-DEMO-002").first()
    if not p1_parent:
        p1_parent = PatientProfile(
            patient_uid="PAT-DEMO-002",
            owner_user_id=patient1_user.id,
            guardian_user_id=patient1_user.id,
            full_name="Rameshwar Sharma (Parent Profile)",
            age=64,
            gender="Male",
            mobile_number="9800000012",
            address="Civil Lines, Sector 4, Lucknow",
            relationship_to_owner="PARENT",
            blood_group="O+",
            allergies="Sulfa drugs",
            is_demo_seed=True,
        )
        db.add(p1_parent)

    db.flush()

    # 4. Fictional Health Camps
    today = date.today()
    camps_seed = [
        {
            "camp_code": "CAMP-2026-NEORIA",
            "name": "Neoria Community Screening & BP Drive",
            "description": "Free general consultation, hypertension, diabetes capillary test, vision, and dental triage camp.",
            "location": "Community Primary Health Center, Neoria Husainpur",
            "city": "Pilibhit",
            "camp_date": today,
            "start_time": "09:00",
            "end_time": "23:59",
            "capacity": 250,
            "services_offered": ["General Checkup", "Blood Pressure Check", "Diabetes Check", "Eye Checkup", "Dental Checkup"],
            "status": "REGISTRATION_OPEN",
        },
        {
            "camp_code": "CAMP-2026-PILIBHIT",
            "name": "Pilibhit District Preventive Health Mela",
            "description": "Multi-specialty rural triage camp focusing on chronic metabolic monitoring and maternal care.",
            "location": "District Civic Hall Ground, Pilibhit",
            "city": "Pilibhit",
            "camp_date": today + timedelta(days=2),
            "start_time": "08:30",
            "end_time": "16:30",
            "capacity": 350,
            "services_offered": ["General Checkup", "Blood Pressure Check", "Diabetes Check", "Eye Checkup", "Dental Checkup"],
            "status": "REGISTRATION_OPEN",
        },
        {
            "camp_code": "CAMP-2026-LUCKNOW",
            "name": "Lucknow Metro Senior Citizens Eye & Dental Camp",
            "description": "Focused geriatric vision acuity, cataract screening, and dental prophylaxis clinic.",
            "location": "Gomti Nagar Community Auditorium",
            "city": "Lucknow",
            "camp_date": today + timedelta(days=5),
            "start_time": "09:30",
            "end_time": "16:00",
            "capacity": 180,
            "services_offered": ["General Checkup", "Eye Checkup", "Dental Checkup"],
            "status": "UPCOMING",
        },
    ]

    camps_by_code: dict[str, HealthCamp] = {}
    for cdata in camps_seed:
        camp = db.query(HealthCamp).filter(HealthCamp.camp_code == cdata["camp_code"]).first()
        if not camp:
            camp = HealthCamp(
                **cdata,
                created_by=users_by_email["admin@camppulse.demo"].id,
                is_demo_seed=True,
            )
            db.add(camp)
            db.flush()
            for idx, dept_name in enumerate(cdata["services_offered"], start=1):
                db.add(
                    CampDepartment(
                        camp_id=camp.id,
                        name=dept_name,
                        room_or_bay=f"Station {idx}",
                        avg_consult_minutes=8 if "Check" in dept_name else 12,
                    )
                )
            db.add(
                StaffAssignment(
                    camp_id=camp.id,
                    user_id=users_by_email["doctor@camppulse.demo"].id,
                    assigned_role="DOCTOR",
                )
            )
            db.add(
                StaffAssignment(
                    camp_id=camp.id,
                    user_id=users_by_email["admin@camppulse.demo"].id,
                    assigned_role="ADMIN",
                )
            )
        camps_by_code[camp.camp_code] = camp

    db.flush()

    # 5. Verified Medicine Catalog + Pharmacy Batches
    meds_by_brand: dict[str, MedicineCatalog] = {}
    for mdata in VERIFIED_MEDICINES_SEED:
        med = db.query(MedicineCatalog).filter(MedicineCatalog.brand_name == mdata["brand_name"]).first()
        if not med:
            med = MedicineCatalog(**mdata)
            db.add(med)
            db.flush()
            batch = InventoryBatch(
                medicine_id=med.id,
                camp_id=camps_by_code["CAMP-2026-NEORIA"].id,
                batch_number=f"BCH-{med.id:03d}-26",
                supplier="JanAushadhi Demo Pharma Depot",
                quantity_available=180 if med.brand_name != "Telma-40" else 18,  # One realistic low-stock demo item
                reorder_threshold=25,
                expiry_date=today + timedelta(days=240),
                is_demo_seed=True,
            )
            db.add(batch)
            db.flush()
            db.add(
                InventoryTransaction(
                    batch_id=batch.id,
                    medicine_id=med.id,
                    tx_type="STOCK_IN",
                    quantity_delta=batch.quantity_available,
                    reference_id="INIT-SEED",
                    performed_by_user_id=users_by_email["doctor@camppulse.demo"].id,
                    notes="Initial fictional camp allocation",
                )
            )
        meds_by_brand[med.brand_name] = med

    # 6. Demo Consultation, Verified Prescription, Active Schedule & Adherence Seed (for immediate UX walkthrough)
    neoria_camp = camps_by_code["CAMP-2026-NEORIA"]
    demo_reg = db.query(Registration).filter(Registration.request_id == "req_demo0001").first()
    if not demo_reg:
        qr_tok = generate_signed_qr_token("HC2026DEMO1", neoria_camp.id)
        demo_reg = Registration(
            request_id="req_demo0001",
            registration_code="HC2026DEMO1",
            camp_id=neoria_camp.id,
            patient_profile_id=p1.id,
            user_id=patient1_user.id,
            full_name=p1.full_name,
            age=p1.age,
            gender=p1.gender,
            mobile_number=p1.mobile_number,
            address=p1.address,
            health_service="General Checkup",
            symptoms="Mild morning fatigue and seasonal headache",
            status="COMPLETED",
            rpa_verified=True,
            qr_token=qr_tok,
            is_demo_seed=True,
        )
        db.add(demo_reg)
        db.flush()

        db.add(
            CheckIn(
                registration_id=demo_reg.id,
                camp_id=neoria_camp.id,
                checked_in_by_user_id=users_by_email["admin@camppulse.demo"].id,
                check_in_method="QR_SCAN",
            )
        )
        db.add(
            QueueToken(
                camp_id=neoria_camp.id,
                department_name="General Checkup",
                registration_id=demo_reg.id,
                patient_profile_id=p1.id,
                assigned_doctor_id=users_by_email["doctor@camppulse.demo"].id,
                token_number="GEN-001",
                sequence_num=1,
                status="COMPLETED",
            )
        )

    demo_rx = db.query(Prescription).filter(Prescription.prescription_uid == "RX-DEMO-2026-01").first()
    if not demo_rx:
        consult = Consultation(
            camp_id=neoria_camp.id,
            registration_id=demo_reg.id,
            patient_profile_id=p1.id,
            doctor_user_id=users_by_email["doctor@camppulse.demo"].id,
            chief_complaint="Mild post-viral fatigue & acidity",
            vitals_json={"bp": "118/76", "pulse": 74, "temp_f": 98.4, "spo2": 99},
            observations="Alert, hydrated, normal systemic exam",
            clinical_notes="Advised hydration, light meals, 5-day supportive symptom care",
            diagnosis="Acid dyspepsia & mild tension headache",
            recommended_tests=["Complete Blood Count (CBC) if fatigue persists"],
            follow_up_date=today + timedelta(days=7),
            is_demo_seed=True,
        )
        db.add(consult)
        db.flush()

        demo_rx = Prescription(
            prescription_uid="RX-DEMO-2026-01",
            patient_profile_id=p1.id,
            consultation_id=consult.id,
            camp_id=neoria_camp.id,
            source_type="DOCTOR_DIGITAL",
            doctor_name="Dr. Aarav Verma",
            clinic_or_hospital="Neoria Community Screening Camp",
            prescription_date=today - timedelta(days=1),
            follow_up_date=today + timedelta(days=7),
            clinical_summary="Supportive gastritis & symptomatic fever/headache management.",
            status="SCHEDULE_ACTIVE",
            automation_status="COMPLETED",
            verified_by_user_id=users_by_email["doctor@camppulse.demo"].id,
            verified_at=datetime.now(timezone.utc) - timedelta(days=1),
            verification_notes="Clinician-verified digital camp prescription.",
            is_demo_seed=True,
        )
        db.add(demo_rx)
        db.flush()

        pan = meds_by_brand["Pan-40"]
        dolo = meds_by_brand["Dolo-650"]

        rx_m1 = PrescriptionMedicine(
            prescription_id=demo_rx.id,
            catalog_medicine_id=pan.id,
            medicine_name="Pan-40 (Pantoprazole)",
            brand_name="Pan-40",
            generic_name="Pantoprazole Sodium",
            strength="40 mg",
            dosage="1 Tablet",
            route="Oral",
            frequency="Once daily before breakfast",
            frequency_abbreviation="OD",
            duration_days=5,
            duration_text="5 days",
            meal_instruction="BEFORE_MEAL",
            special_instructions="Swallow whole 30 minutes before morning meal",
            is_prn=False,
            is_verified=True,
            verified_by_user_id=users_by_email["doctor@camppulse.demo"].id,
        )
        rx_m2 = PrescriptionMedicine(
            prescription_id=demo_rx.id,
            catalog_medicine_id=dolo.id,
            medicine_name="Dolo-650 (Paracetamol)",
            brand_name="Dolo-650",
            generic_name="Paracetamol",
            strength="650 mg",
            dosage="1 Tablet",
            route="Oral",
            frequency="When required for fever/headache (max 3/day)",
            frequency_abbreviation="SOS",
            duration_days=5,
            duration_text="5 days (As needed)",
            meal_instruction="AFTER_MEAL",
            special_instructions="Take only if fever > 100°F or headache; minimum 6 hours apart",
            is_prn=True,
            is_verified=True,
            verified_by_user_id=users_by_email["doctor@camppulse.demo"].id,
        )
        db.add_all([rx_m1, rx_m2])
        db.flush()

        sched = MedicationSchedule(
            patient_profile_id=p1.id,
            prescription_id=demo_rx.id,
            prescription_medicine_id=rx_m1.id,
            catalog_medicine_id=pan.id,
            medicine_display_name="Pan-40 (40 mg)",
            verified_dosage="1 Tablet",
            frequency_label="Once daily before breakfast",
            frequency_type="DAILY_TIMES",
            confirmed_times=["07:30"],
            meal_instruction="BEFORE_MEAL",
            is_as_needed=False,
            start_date=today - timedelta(days=1),
            end_date=today + timedelta(days=3),
            timezone="Asia/Kolkata",
            verification_status="VERIFIED",
            status="ACTIVE",
        )
        db.add(sched)
        db.flush()

        # Yesterday's taken dose + today's morning dose + upcoming doses
        ist = timezone(timedelta(hours=5, minutes=30))
        for d_offset in range(-1, 4):
            d_date = today + timedelta(days=d_offset)
            local_dt = datetime(d_date.year, d_date.month, d_date.day, 7, 30, tzinfo=ist)
            utc_dt = local_dt.astimezone(timezone.utc)
            dose_status = "TAKEN" if d_offset == -1 else "PENDING"
            dose = ScheduledDose(
                schedule_id=sched.id,
                patient_profile_id=p1.id,
                medicine_display_name="Pan-40 (40 mg)",
                dosage_label="1 Tablet",
                meal_instruction="BEFORE_MEAL",
                scheduled_local_date=d_date,
                scheduled_local_time="07:30",
                slot_label="MORNING",
                scheduled_at_utc=utc_dt,
                status=dose_status,
                action_taken_at=utc_dt if dose_status == "TAKEN" else None,
                reported_source="PATIENT_REPORTED" if dose_status == "TAKEN" else None,
            )
            db.add(dose)
            db.flush()
            if dose_status == "TAKEN":
                db.add(
                    AdherenceRecord(
                        scheduled_dose_id=dose.id,
                        patient_profile_id=p1.id,
                        recorded_by_user_id=patient1_user.id,
                        action="TAKEN",
                        verification_type="PATIENT_REPORTED",
                        notes="Demo initial dose taken before breakfast",
                    )
                )

    # 7. Application default settings
    if not db.query(ApplicationSetting).filter(ApplicationSetting.key == "platform_meta").first():
        db.add(
            ApplicationSetting(
                key="platform_meta",
                value_json={
                    "platform_name": "CampPulse AI 2.0",
                    "tagline": "From Registration to Recovery",
                    "demo_seed_banner": "Fictional demonstration seed records are marked for evaluation safety.",
                    "excel_registry_path": str(REGISTRATIONS_XLSX_PATH),
                },
                description="Global CampPulse AI 2.0 runtime configuration",
            )
        )

    db.commit()
    return {
        "roles": db.query(Role).count(),
        "users": db.query(User).count(),
        "camps": db.query(HealthCamp).count(),
        "medicines": db.query(MedicineCatalog).count(),
        "prescriptions": db.query(Prescription).count(),
    }
