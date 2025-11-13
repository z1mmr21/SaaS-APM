// ===================================================================
// ИСПРАВЛЕННАЯ ВЕРСИЯ UNREAL ENGINE OBJECT DUMPER
// ===================================================================
//
// ОСНОВНЫЕ ИСПРАВЛЕНИЯ:
// 1. Правильная обработка FFieldClass (не UClass)
// 2. Валидация всех прочитанных указателей
// 3. Корректная обработка битовых полей (bool properties)
// 4. Улучшенная обработка ошибок чтения
// 5. Правильные оффсеты для различных типов свойств
// 6. Логирование для отладки
// ===================================================================

#pragma once
#include <cstdint>
#include <string>
#include <vector>
#include <unordered_map>
#include <unordered_set>
#include <functional>
#include <sstream>
#include <algorithm>
#include <fstream>
#include <queue>

// ===================================================================
// ОФФСЕТЫ (могут отличаться в зависимости от версии UE)
// ===================================================================
constexpr uintptr_t OFFSET_NAME_PRIVATE = 0x50;
constexpr uintptr_t OFFSET_SUPER_STRUCT = 0x70;
constexpr uintptr_t OFFSET_CHILDREN = 0x88;
constexpr uintptr_t OFFSET_NEXT_UFIELD = 0x58;
constexpr uintptr_t OFFSET_CHILD_PROPERTIES = 0xC0;
constexpr uintptr_t OFFSET_PROPRETY_FNAME = 0x60;
constexpr uintptr_t OFFSET_PROPERTY_OFFSET = 0x84;
constexpr uintptr_t OFFSET_PROPERTY_SIZE = 0x74;
constexpr uintptr_t OFFSET_FFIELD_CLASS_PRIVATE = 0x48;
constexpr uintptr_t OFFSET_NEXT_FFIELD = 0x58;
constexpr uintptr_t OFFSET_FSTRUCTPROPERTY_STRUCT = 0xB0;
constexpr uintptr_t OFFSET_UENUM_NAMES = 0x70;
constexpr uintptr_t OFFSET_UFUNCTION_FUNC = 0xE0;
constexpr uintptr_t OFFSET_UFUNCTION_NUM_PARMS = 0xEC;

// НОВЫЕ ОФФСЕТЫ для правильной работы
constexpr uintptr_t OFFSET_PROPERTY_CLASS = 0x70;     // Для ObjectProperty
constexpr uintptr_t OFFSET_ARRAY_INNER = 0x70;        // Для ArrayProperty
constexpr uintptr_t OFFSET_MAP_KEY_PROP = 0x70;       // Для MapProperty
constexpr uintptr_t OFFSET_MAP_VALUE_PROP = 0x78;     // Для MapProperty
constexpr uintptr_t OFFSET_ENUM_ENUM = 0x70;          // Для EnumProperty
constexpr uintptr_t OFFSET_PROPERTY_FLAGS = 0x50;     // PropertyFlags

// PropertyFlags
constexpr uint64_t CPF_Edit = 0x0000000000000001;
constexpr uint64_t CPF_ConstParm = 0x0000000000000080;
constexpr uint64_t CPF_OutParm = 0x0000000000000100;
constexpr uint64_t CPF_ReturnParm = 0x0000000000000400;
constexpr uint64_t CPF_DisableEditOnTemplate = 0x0000000000000800;
constexpr uint64_t CPF_Transient = 0x0000000000002000;

struct DumperConfig {
    uint64_t guobjectarray_base = 0;
    uint32_t num_chunks = 4;
    uint32_t chunk_len = 64 * 1024;
    uint32_t offset_chunks_ptr = 0x0;
    uint32_t size_uobject_item = 0x28;
    std::function<std::string(uint32_t, uint32_t)> resolve_name;
    std::string output_header = "DumpedClasses.hpp";
    std::string output_log = "DumpLog.txt";
    bool enable_debug_log = true;  // НОВОЕ: включить подробное логирование
};

// ВНЕШНИЕ ФУНКЦИИ (предполагается что они определены где-то)
extern uint64_t controlRegister;
namespace hypercall {
    extern void read_guest_virtual_memory(void* buffer, uint64_t address, uint64_t cr3, size_t size);
}
extern uint64_t DecryptClass(uint64_t object);
extern uint64_t DecryptOuter(uint64_t object);

template<typename T>
inline T ReadMemory(uint64_t address) {
    T value{};
    hypercall::read_guest_virtual_memory(&value, address, controlRegister, sizeof(T));
    return value;
}

// ===================================================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ С ВАЛИДАЦИЕЙ
// ===================================================================
static inline bool IsValidPointer(uint64_t addr) {
    // Базовая валидация указателей (можно расширить)
    return addr >= 0x10000 && addr < 0x7FFFFFFFFFFF;
}

static inline uint32_t ReadU32(uint64_t addr) {
    if (!IsValidPointer(addr)) return 0;
    return ReadMemory<uint32_t>(addr);
}

static inline uint64_t ReadU64(uint64_t addr) {
    if (!IsValidPointer(addr)) return 0;
    return ReadMemory<uint64_t>(addr);
}

static std::string FNameToString(uint64_t object, const DumperConfig& cfg, uint64_t fname_addr)
{
    if (!IsValidPointer(fname_addr)) {
        return "<InvalidFName>";
    }

    uint32_t idx = ReadU32(fname_addr);
    uint32_t num = ReadU32(fname_addr + 4);

    // Проверка на валидность индекса
    if (idx == 0 || idx == 0xFFFFFFFF) {
        return "None";
    }

    if (!cfg.resolve_name) {
        return "<NoResolver>";
    }

    std::string result = cfg.resolve_name(idx, num);

    // ИСПРАВЛЕНИЕ: Фильтруем мусорные имена
    if (result.empty() || result.find('\0') != std::string::npos) {
        return "None";
    }

    // ИСПРАВЛЕНИЕ: Проверяем не является ли это путем к ассету
    if (result.find("/Game/") == 0 || result.find("/Script/") == 0 || result.find("/Engine/") == 0) {
        // Это путь, возвращаем только последнюю часть
        size_t lastSlash = result.find_last_of('/');
        if (lastSlash != std::string::npos && lastSlash + 1 < result.size()) {
            return result.substr(lastSlash + 1);
        }
    }

    return result;
}

static std::string GetObjectShortName(uint64_t object_addr, const DumperConfig& cfg)
{
    if (!IsValidPointer(object_addr)) {
        return "Invalid";
    }
    return FNameToString(object_addr, cfg, object_addr + OFFSET_NAME_PRIVATE);
}

static std::string BuildOuterFullName(uint64_t object_addr, const DumperConfig& cfg)
{
    if (!IsValidPointer(object_addr)) {
        return "Invalid";
    }

    std::vector<std::string> parts;
    parts.push_back(GetObjectShortName(object_addr, cfg));

    uint64_t curr = object_addr;
    std::unordered_set<uint64_t> visited;
    int max_depth = 50; // Защита от бесконечных циклов

    while (max_depth-- > 0)
    {
        if (!visited.insert(curr).second)
        {
            if (cfg.enable_debug_log) {
                printf("[!] Outer chain loop detected at 0x%llX\n", (unsigned long long)curr);
            }
            break;
        }

        uint64_t outer = DecryptOuter(curr);
        if (!IsValidPointer(outer) || outer == curr)
            break;

        std::string outer_name = GetObjectShortName(outer, cfg);
        if (outer_name.empty() || outer_name == "None" || outer_name == "Invalid")
            break;

        parts.push_back(outer_name);
        curr = outer;
    }

    std::reverse(parts.begin(), parts.end());
    std::ostringstream oss;
    for (size_t i = 0; i < parts.size(); ++i)
    {
        if (i) oss << ".";
        oss << parts[i];
    }
    return oss.str();
}

// ===================================================================
// ИСПРАВЛЕННАЯ ФУНКЦИЯ ОПРЕДЕЛЕНИЯ ТИПА СВОЙСТВА
// ===================================================================
static std::string GetFFieldClassName(uint64_t ffield_addr, const DumperConfig& cfg)
{
    if (!IsValidPointer(ffield_addr)) {
        return "Unknown";
    }

    // ИСПРАВЛЕНИЕ: FField.ClassPrivate это указатель на FFieldClass, а не UClass
    uint64_t class_private = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);
    if (!IsValidPointer(class_private)) {
        if (cfg.enable_debug_log) {
            printf("[!] Invalid FFieldClass at FField 0x%llX\n", (unsigned long long)ffield_addr);
        }
        return "Unknown";
    }

    // FFieldClass тоже имеет Name по оффсету OFFSET_NAME_PRIVATE
    std::string class_name = FNameToString(class_private, cfg, class_private + OFFSET_NAME_PRIVATE);

    if (cfg.enable_debug_log && (class_name.empty() || class_name == "None")) {
        printf("[!] FFieldClass has invalid name at 0x%llX\n", (unsigned long long)class_private);
    }

    return class_name;
}

static std::string GetPropertyTypeName(uint64_t ffield_addr, const DumperConfig& cfg)
{
    if (!IsValidPointer(ffield_addr)) {
        return "Unknown";
    }

    std::string class_name = GetFFieldClassName(ffield_addr, cfg);

    if (class_name == "Unknown" || class_name.empty()) {
        return "Unknown";
    }

    // ===== ПРИМИТИВНЫЕ ТИПЫ =====
    if (class_name == "BoolProperty")   return "bool";
    if (class_name == "Int8Property")   return "int8_t";
    if (class_name == "ByteProperty")   return "uint8_t";
    if (class_name == "Int16Property")  return "int16_t";
    if (class_name == "UInt16Property") return "uint16_t";
    if (class_name == "IntProperty")    return "int32_t";
    if (class_name == "UInt32Property") return "uint32_t";
    if (class_name == "Int64Property")  return "int64_t";
    if (class_name == "UInt64Property") return "uint64_t";
    if (class_name == "FloatProperty")  return "float";
    if (class_name == "DoubleProperty") return "double";
    if (class_name == "NameProperty")   return "FName";
    if (class_name == "StrProperty")    return "FString";
    if (class_name == "TextProperty")   return "FText";

    // ===== STRUCT PROPERTY =====
    if (class_name == "StructProperty")
    {
        uint64_t struct_addr = ReadU64(ffield_addr + OFFSET_FSTRUCTPROPERTY_STRUCT);
        if (IsValidPointer(struct_addr)) {
            std::string struct_name = GetObjectShortName(struct_addr, cfg);
            if (!struct_name.empty() && struct_name != "None" && struct_name != "Invalid") {
                return struct_name;
            }
        }
        return "FStruct";
    }

    // ===== OBJECT PROPERTIES =====
    if (class_name == "ObjectProperty" ||
        class_name == "ObjectPropertyBase" ||
        class_name == "WeakObjectProperty" ||
        class_name == "LazyObjectProperty" ||
        class_name == "SoftObjectProperty" ||
        class_name == "SoftClassProperty" ||
        class_name == "ClassProperty")
    {
        uint64_t prop_class = ReadU64(ffield_addr + OFFSET_PROPERTY_CLASS);
        if (IsValidPointer(prop_class)) {
            std::string obj_class_name = GetObjectShortName(prop_class, cfg);
            if (!obj_class_name.empty() && obj_class_name != "None" && obj_class_name != "Invalid") {
                return obj_class_name + "*";
            }
        }

        // Fallback в зависимости от типа
        if (class_name == "ClassProperty" || class_name == "SoftClassProperty")
            return "UClass*";
        return "UObject*";
    }

    // ===== ARRAY PROPERTY =====
    if (class_name == "ArrayProperty")
    {
        uint64_t inner = ReadU64(ffield_addr + OFFSET_ARRAY_INNER);
        if (IsValidPointer(inner)) {
            std::string inner_type = GetPropertyTypeName(inner, cfg);
            if (!inner_type.empty() && inner_type != "Unknown") {
                return "TArray<" + inner_type + ">";
            }
        }
        return "TArray<Unknown>";
    }

    // ===== MAP PROPERTY =====
    if (class_name == "MapProperty")
    {
        uint64_t key = ReadU64(ffield_addr + OFFSET_MAP_KEY_PROP);
        uint64_t value = ReadU64(ffield_addr + OFFSET_MAP_VALUE_PROP);

        std::string keyType = "Unknown";
        std::string valueType = "Unknown";

        if (IsValidPointer(key)) {
            keyType = GetPropertyTypeName(key, cfg);
        }
        if (IsValidPointer(value)) {
            valueType = GetPropertyTypeName(value, cfg);
        }

        return "TMap<" + keyType + ", " + valueType + ">";
    }

    // ===== SET PROPERTY =====
    if (class_name == "SetProperty")
    {
        uint64_t element = ReadU64(ffield_addr + 0x70); // ElementProp
        if (IsValidPointer(element)) {
            std::string elem_type = GetPropertyTypeName(element, cfg);
            if (!elem_type.empty() && elem_type != "Unknown") {
                return "TSet<" + elem_type + ">";
            }
        }
        return "TSet<Unknown>";
    }

    // ===== ENUM PROPERTY =====
    if (class_name == "EnumProperty")
    {
        uint64_t enum_addr = ReadU64(ffield_addr + OFFSET_ENUM_ENUM);
        if (IsValidPointer(enum_addr)) {
            std::string enum_name = GetObjectShortName(enum_addr, cfg);
            if (!enum_name.empty() && enum_name != "None" && enum_name != "Invalid") {
                return enum_name;
            }
        }

        // EnumProperty имеет UnderlyingProp (обычно ByteProperty)
        uint64_t underlying = ReadU64(ffield_addr + 0x78);
        if (IsValidPointer(underlying)) {
            return GetPropertyTypeName(underlying, cfg);
        }

        return "uint8_t";
    }

    // ===== DELEGATE PROPERTIES =====
    if (class_name == "DelegateProperty") return "FDelegate";
    if (class_name == "MulticastDelegateProperty") return "FMulticastDelegate";
    if (class_name == "MulticastInlineDelegateProperty") return "FMulticastInlineDelegate";
    if (class_name == "MulticastSparseDelegateProperty") return "FMulticastSparseDelegate";

    // ===== INTERFACE PROPERTY =====
    if (class_name == "InterfaceProperty")
    {
        uint64_t interface_class = ReadU64(ffield_addr + 0x70);
        if (IsValidPointer(interface_class)) {
            std::string iface_name = GetObjectShortName(interface_class, cfg);
            if (!iface_name.empty() && iface_name != "None") {
                return "TScriptInterface<" + iface_name + ">";
            }
        }
        return "FScriptInterface";
    }

    // ===== FIELD PATH PROPERTY =====
    if (class_name == "FieldPathProperty") return "TFieldPath";

    // FALLBACK: возвращаем имя класса свойства
    if (cfg.enable_debug_log) {
        printf("[?] Unknown property type: %s at 0x%llX\n", class_name.c_str(), (unsigned long long)ffield_addr);
    }
    return class_name;
}

// ===================================================================
// СБОР СВОЙСТВ КЛАССА/СТРУКТУРЫ
// ===================================================================
namespace UnrealDump {

    struct PropertyInfo {
        std::string name;
        std::string type_name;
        uint32_t offset;
        uint32_t size;
        bool is_bitfield;
        int bitfield_offset; // Для битовых полей
    };

    struct ClassInfo {
        uint64_t addr;
        std::string name;
        std::string full_name;
        std::string super_name;
        uint64_t super_addr;
        std::vector<PropertyInfo> properties;
    };

} // namespace UnrealDump

static void CollectClassProperties(uint64_t class_addr, const DumperConfig& cfg,
    std::vector<UnrealDump::PropertyInfo>& out)
{
    if (!IsValidPointer(class_addr)) {
        return;
    }

    // ===== 1. FField chain (UE 4.25+) =====
    uint64_t f = ReadU64(class_addr + OFFSET_CHILD_PROPERTIES);
    int field_count = 0;
    std::unordered_set<uint64_t> visited_fields;

    while (IsValidPointer(f) && field_count < 1000) // Защита от бесконечных циклов
    {
        if (!visited_fields.insert(f).second) {
            if (cfg.enable_debug_log) {
                printf("[!] FField loop detected at 0x%llX\n", (unsigned long long)f);
            }
            break;
        }

        UnrealDump::PropertyInfo p;
        p.name = FNameToString(class_addr, cfg, f + OFFSET_PROPRETY_FNAME);
        p.type_name = GetPropertyTypeName(f, cfg);
        p.offset = ReadU32(f + OFFSET_PROPERTY_OFFSET);
        p.size = ReadU32(f + OFFSET_PROPERTY_SIZE);
        p.is_bitfield = false;
        p.bitfield_offset = -1;

        // ИСПРАВЛЕНИЕ: Проверка на битовое поле
        std::string field_class = GetFFieldClassName(f, cfg);
        if (field_class == "BoolProperty") {
            // BoolProperty может быть битовым или нативным bool
            // Битовые поля имеют размер 1 и смещение бита
            uint8_t byte_offset = ReadU32(f + 0x78); // ByteOffset
            uint8_t byte_mask = ReadU32(f + 0x79);   // ByteMask
            uint8_t field_size = ReadU32(f + 0x7A);  // FieldSize

            if (byte_mask != 0xFF) {
                // Это битовое поле
                p.is_bitfield = true;
                // Вычисляем битовое смещение из маски
                int bit_pos = 0;
                for (int i = 0; i < 8; i++) {
                    if (byte_mask & (1 << i)) {
                        bit_pos = i;
                        break;
                    }
                }
                p.bitfield_offset = bit_pos;
                p.type_name = "bool"; // Убеждаемся что тип bool
            }
        }

        // Пропускаем свойства с некорректными именами
        if (p.name.empty() || p.name == "None" || p.name == "<InvalidFName>") {
            f = ReadU64(f + OFFSET_NEXT_FFIELD);
            field_count++;
            continue;
        }

        out.push_back(p);
        f = ReadU64(f + OFFSET_NEXT_FFIELD);
        field_count++;
    }

    // ===== 2. Legacy UField chain (UE 4.24 и ранее) =====
    uint64_t field = ReadU64(class_addr + OFFSET_CHILDREN);
    int ufield_count = 0;
    std::unordered_set<uint64_t> visited_ufields;

    while (IsValidPointer(field) && ufield_count < 1000)
    {
        if (!visited_ufields.insert(field).second) {
            if (cfg.enable_debug_log) {
                printf("[!] UField loop detected at 0x%llX\n", (unsigned long long)field);
            }
            break;
        }

        uint64_t fieldClass = DecryptClass(field);
        if (!IsValidPointer(fieldClass)) {
            field = ReadU64(field + OFFSET_NEXT_UFIELD);
            ufield_count++;
            continue;
        }

        std::string fieldClassName = GetObjectShortName(fieldClass, cfg);
        std::string fieldName = GetObjectShortName(field, cfg);

        // Только если это Property
        if (fieldClassName.find("Property") != std::string::npos)
        {
            UnrealDump::PropertyInfo p;
            p.name = fieldName;
            p.type_name = fieldClassName;
            p.offset = ReadU32(field + OFFSET_PROPERTY_OFFSET);
            p.size = ReadU32(field + OFFSET_PROPERTY_SIZE);
            p.is_bitfield = false;
            p.bitfield_offset = -1;

            if (!p.name.empty() && p.name != "None") {
                out.push_back(p);
            }
        }

        field = ReadU64(field + OFFSET_NEXT_UFIELD);
        ufield_count++;
    }

    if (cfg.enable_debug_log && out.empty()) {
        printf("[!] No properties found for class 0x%llX\n", (unsigned long long)class_addr);
    }
}

static UnrealDump::ClassInfo BuildClassInfo(uint64_t uclass_addr, const DumperConfig& cfg)
{
    UnrealDump::ClassInfo c;
    c.addr = uclass_addr;
    c.name = GetObjectShortName(uclass_addr, cfg);
    c.full_name = BuildOuterFullName(uclass_addr, cfg);

    uint64_t super = ReadU64(uclass_addr + OFFSET_SUPER_STRUCT);
    if (IsValidPointer(super)) {
        c.super_name = GetObjectShortName(super, cfg);
        if (c.super_name == "None" || c.super_name.empty()) {
            c.super_name = "";
            c.super_addr = 0;
        } else {
            c.super_addr = super;
        }
    } else {
        c.super_addr = 0;
    }

    CollectClassProperties(uclass_addr, cfg, c.properties);
    return c;
}

static UnrealDump::ClassInfo BuildStructInfo(uint64_t ustruct_addr, const DumperConfig& cfg)
{
    UnrealDump::ClassInfo s;
    s.addr = ustruct_addr;
    s.name = GetObjectShortName(ustruct_addr, cfg);
    s.full_name = BuildOuterFullName(ustruct_addr, cfg);
    s.super_addr = ReadU64(ustruct_addr + OFFSET_SUPER_STRUCT);
    if (IsValidPointer(s.super_addr)) {
        s.super_name = GetObjectShortName(s.super_addr, cfg);
        if (s.super_name == "None" || s.super_name.empty()) {
            s.super_name = "";
            s.super_addr = 0;
        }
    } else {
        s.super_addr = 0;
    }
    CollectClassProperties(ustruct_addr, cfg, s.properties);
    return s;
}

// ===================================================================
// ФУНКЦИИ И ЕНАМЫ
// ===================================================================
struct FunctionInfo {
    std::string name;
    std::string full_name;
    uint64_t func_ptr;
    uint32_t num_params;
    std::vector<UnrealDump::PropertyInfo> params;
};

static FunctionInfo BuildFunctionInfo(uint64_t ufunc_addr, const DumperConfig& cfg)
{
    FunctionInfo f;
    f.name = GetObjectShortName(ufunc_addr, cfg);
    f.full_name = BuildOuterFullName(ufunc_addr, cfg);
    f.func_ptr = ReadU64(ufunc_addr + OFFSET_UFUNCTION_FUNC);
    f.num_params = ReadU32(ufunc_addr + OFFSET_UFUNCTION_NUM_PARMS);

    CollectClassProperties(ufunc_addr, cfg, f.params);
    return f;
}

struct EnumInfo {
    uint64_t addr;
    std::string name;
    std::vector<std::pair<std::string, int64_t>> values;
};

static EnumInfo BuildEnumInfo(uint64_t uenum_addr, const DumperConfig& cfg)
{
    EnumInfo e;
    e.addr = uenum_addr;
    e.name = GetObjectShortName(uenum_addr, cfg);

    uint64_t names_array = ReadU64(uenum_addr + OFFSET_UENUM_NAMES);
    if (!IsValidPointer(names_array)) {
        return e;
    }

    uint32_t num = ReadU32(names_array + 0x8); // Num
    uint64_t data_ptr = ReadU64(names_array);  // Data

    if (!IsValidPointer(data_ptr) || num > 10000) { // Защита от мусора
        return e;
    }

    for (uint32_t i = 0; i < num; i++)
    {
        uint64_t pair = data_ptr + i * 0x10;
        uint32_t fname_idx = ReadU32(pair);
        int64_t value = ReadU64(pair + 8);

        if (fname_idx == 0 || fname_idx == 0xFFFFFFFF) {
            continue;
        }

        std::string elem_name = cfg.resolve_name(fname_idx, 0);
        if (!elem_name.empty() && elem_name != "None") {
            e.values.push_back({ elem_name, value });
        }
    }

    return e;
}

// ===================================================================
// ОСНОВНАЯ ФУНКЦИЯ ДАМПА
// ===================================================================
namespace UnrealDump {

    void DumpAllObjects(const DumperConfig& cfg)
    {
        std::ofstream cpp(cfg.output_header);
        std::ofstream log(cfg.output_log);
        if (!cpp || !log)
        {
            printf("[!] Failed to open output files.\n");
            return;
        }

        cpp << "// ===== Auto-Generated UE Dump =====\n";
        cpp << "// Generated with improved dumper\n";
        cpp << "// Includes proper type detection and validation\n\n";
        cpp << "#pragma once\n\n";

        const uint64_t chunks_ptr = cfg.guobjectarray_base + cfg.offset_chunks_ptr;

        std::unordered_map<uint64_t, ClassInfo> classes;
        std::unordered_map<uint64_t, ClassInfo> structs;
        std::unordered_map<uint64_t, EnumInfo> enums;
        std::unordered_map<uint64_t, FunctionInfo> functions;
        std::queue<uint64_t> dumpQueue;

        printf("[+] Starting UE object dump...\n");
        printf("[+] GUObjectArray base: 0x%llX\n", (unsigned long long)cfg.guobjectarray_base);

        // ===== 1. Сбор объектов из GUObjectArray =====
        for (uint32_t chunk = 0; chunk < cfg.num_chunks; ++chunk)
        {
            uint64_t chunk_base = ReadU64(chunks_ptr + 8ull * chunk);
            if (!IsValidPointer(chunk_base)) {
                if (cfg.enable_debug_log) {
                    printf("[!] Invalid chunk %u at 0x%llX\n", chunk, (unsigned long long)(chunks_ptr + 8ull * chunk));
                }
                continue;
            }

            if (cfg.enable_debug_log) {
                printf("[+] Processing chunk %u at 0x%llX\n", chunk, (unsigned long long)chunk_base);
            }

            for (uint32_t i = 0; i < cfg.chunk_len; ++i)
            {
                uint64_t item = chunk_base + (uint64_t)i * cfg.size_uobject_item;
                uint64_t object = ReadU64(item);
                if (!IsValidPointer(object))
                    continue;

                uint64_t class_addr = DecryptClass(object);
                if (!IsValidPointer(class_addr))
                    continue;

                std::string class_name = GetObjectShortName(class_addr, cfg);
                std::string object_name = GetObjectShortName(object, cfg);

                // КЛАССЫ
                if (class_name == "Class" ||
                    class_name == "BlueprintGeneratedClass" ||
                    class_name == "Interface" ||
                    class_name == "WidgetBlueprintGeneratedClass" ||
                    class_name == "AnimBlueprintGeneratedClass")
                {
                    if (object_name.empty() || object_name == "None" ||
                        object_name == "Invalid" || object_name.starts_with("SKEL_") ||
                        object_name.starts_with("REINST_") || object_name.starts_with("TRASHCLASS_"))
                        continue;

                    if (!classes.count(object))
                    {
                        auto info = BuildClassInfo(object, cfg);
                        if (!info.name.empty() && info.name != "None") {
                            classes[object] = info;
                            dumpQueue.push(object);

                            if (cfg.enable_debug_log && classes.size() % 100 == 0) {
                                printf("[+] Found %zu classes...\n", classes.size());
                            }
                        }
                    }
                }
                // СТРУКТУРЫ
                else if (class_name == "ScriptStruct" || class_name == "Struct")
                {
                    if (object_name.empty() || object_name == "None" || object_name == "Invalid")
                        continue;

                    auto info = BuildStructInfo(object, cfg);
                    if (!info.name.empty() && info.name != "None") {
                        structs[object] = info;
                    }
                }
                // ЕНАМЫ
                else if (class_name == "Enum")
                {
                    if (object_name.empty() || object_name == "None" || object_name == "Invalid")
                        continue;

                    auto info = BuildEnumInfo(object, cfg);
                    if (!info.name.empty() && !info.values.empty()) {
                        enums[object] = info;
                    }
                }
                // ФУНКЦИИ
                else if (class_name == "Function")
                {
                    if (object_name.empty() || object_name == "None" || object_name == "Invalid")
                        continue;

                    auto info = BuildFunctionInfo(object, cfg);
                    if (!info.name.empty() && info.name != "None") {
                        functions[object] = info;
                    }
                }
            }
        }

        printf("[+] Initial collection complete. Found:\n");
        printf("    Classes:   %zu\n", classes.size());
        printf("    Structs:   %zu\n", structs.size());
        printf("    Enums:     %zu\n", enums.size());
        printf("    Functions: %zu\n", functions.size());

        // ===== 2. Добавляем родительские классы =====
        printf("[+] Resolving parent classes...\n");
        std::unordered_set<uint64_t> processed_supers;

        while (!dumpQueue.empty())
        {
            uint64_t clsAddr = dumpQueue.front();
            dumpQueue.pop();

            auto it = classes.find(clsAddr);
            if (it == classes.end())
                continue;

            auto& info = it->second;
            uint64_t super = info.super_addr;
            int depth = 0;

            while (IsValidPointer(super) && depth < 50) // Защита от глубоких иерархий
            {
                if (!classes.count(super) && !processed_supers.count(super))
                {
                    processed_supers.insert(super);
                    auto superInfo = BuildClassInfo(super, cfg);

                    if (!superInfo.name.empty() && superInfo.name != "None" && superInfo.name != "Invalid")
                    {
                        if (cfg.enable_debug_log) {
                            printf("[+] Auto-adding super class: %s (0x%llX)\n",
                                superInfo.name.c_str(), (unsigned long long)super);
                        }
                        classes[super] = superInfo;
                        dumpQueue.push(super);
                    }
                }
                super = ReadU64(super + OFFSET_SUPER_STRUCT);
                depth++;
            }
        }

        printf("[+] After parent resolution: %zu classes\n", classes.size());

        // ===== 3. Генерация C++ файла =====
        printf("[+] Writing output files...\n");

        // ЕНАМЫ (выводим первыми, т.к. могут использоваться в классах)
        cpp << "// ===== ENUMS =====\n\n";
        for (auto& [addr, e] : enums)
        {
            if (e.values.empty()) continue;

            cpp << "enum class " << e.name << " : uint8_t {\n";
            for (size_t i = 0; i < e.values.size(); ++i)
            {
                cpp << "    " << e.values[i].first << " = " << e.values[i].second;
                if (i + 1 < e.values.size()) cpp << ",";
                cpp << "\n";
            }
            cpp << "};\n\n";

            log << "[ENUM 0x" << std::hex << e.addr << "] " << e.name << "\n";
            for (auto& val : e.values) {
                log << "  " << val.first << " = " << std::dec << val.second << "\n";
            }
        }

        // СТРУКТУРЫ
        cpp << "// ===== STRUCTS =====\n\n";
        for (auto& [addr, s] : structs)
        {
            cpp << "struct " << s.name;
            if (!s.super_name.empty() && s.super_name != s.name) {
                cpp << " : public " << s.super_name;
            }
            cpp << "\n{\n";

            if (s.properties.empty()) {
                cpp << "    // No properties\n";
            } else {
                for (auto& p : s.properties) {
                    cpp << "    " << p.type_name << " " << p.name;
                    if (p.is_bitfield && p.bitfield_offset >= 0) {
                        cpp << " : 1"; // Битовое поле
                    }
                    cpp << "; // Offset: 0x" << std::hex << p.offset
                        << ", Size: 0x" << p.size << std::dec << "\n";
                }
            }
            cpp << "};\n\n";

            log << "[STRUCT 0x" << std::hex << s.addr << "] " << s.full_name << "\n";
            for (auto& p : s.properties) {
                log << "  +0x" << std::hex << p.offset << " [0x" << p.size << "] "
                    << p.type_name << " " << p.name << "\n" << std::dec;
            }
        }

        // КЛАССЫ
        cpp << "// ===== CLASSES =====\n\n";
        for (auto& [addr, c] : classes)
        {
            cpp << "class " << c.name;
            if (!c.super_name.empty() && c.super_name != c.name) {
                cpp << " : public " << c.super_name;
            }
            cpp << "\n{\npublic:\n";

            if (c.properties.empty()) {
                cpp << "    // No properties\n";
            } else {
                for (auto& p : c.properties) {
                    cpp << "    " << p.type_name << " " << p.name;
                    if (p.is_bitfield && p.bitfield_offset >= 0) {
                        cpp << " : 1"; // Битовое поле
                    }
                    cpp << "; // Offset: 0x" << std::hex << p.offset
                        << ", Size: 0x" << p.size << std::dec << "\n";
                }
            }
            cpp << "};\n\n";

            log << "[CLASS 0x" << std::hex << c.addr << "] " << c.full_name << "\n";
            if (!c.super_name.empty()) {
                log << "  Inherits: " << c.super_name << " (0x" << std::hex << c.super_addr << ")\n" << std::dec;
            }
            for (auto& p : c.properties) {
                log << "  +0x" << std::hex << p.offset << " [0x" << p.size << "] "
                    << p.type_name << " " << p.name << "\n" << std::dec;
            }
        }

        // ФУНКЦИИ (опционально)
        cpp << "// ===== FUNCTIONS =====\n\n";
        for (auto& [addr, f] : functions)
        {
            cpp << "// Function: " << f.full_name << "\n";
            cpp << "// Address: 0x" << std::hex << f.func_ptr << std::dec << "\n";
            cpp << "// Parameters: " << f.num_params << "\n";

            if (!f.params.empty()) {
                cpp << "// Params:\n";
                for (auto& p : f.params) {
                    cpp << "//   " << p.type_name << " " << p.name
                        << " (offset: 0x" << std::hex << p.offset << ")\n" << std::dec;
                }
            }
            cpp << "\n";
        }

        cpp.close();
        log.close();

        printf("\n[+] Dump completed successfully!\n");
        printf("    Classes:   %zu\n", classes.size());
        printf("    Structs:   %zu\n", structs.size());
        printf("    Enums:     %zu\n", enums.size());
        printf("    Functions: %zu\n", functions.size());
        printf("    Output:    %s\n", cfg.output_header.c_str());
        printf("    Log:       %s\n", cfg.output_log.c_str());
    }

} // namespace UnrealDump
