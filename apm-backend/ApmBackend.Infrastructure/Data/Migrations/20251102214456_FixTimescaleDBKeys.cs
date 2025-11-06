using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace ApmBackend.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class FixTimescaleDBKeys : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_system_metrics",
                table: "system_metrics");

            migrationBuilder.DropPrimaryKey(
                name: "PK_process_metrics",
                table: "process_metrics");

            migrationBuilder.AlterColumn<long>(
                name: "id",
                table: "system_metrics",
                type: "bigint",
                nullable: false,
                oldClrType: typeof(long),
                oldType: "bigint")
                .OldAnnotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn);

            migrationBuilder.AlterColumn<long>(
                name: "id",
                table: "process_metrics",
                type: "bigint",
                nullable: false,
                oldClrType: typeof(long),
                oldType: "bigint")
                .OldAnnotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn);

            migrationBuilder.AddPrimaryKey(
                name: "PK_system_metrics",
                table: "system_metrics",
                columns: new[] { "id", "timestamp" });

            migrationBuilder.AddPrimaryKey(
                name: "PK_process_metrics",
                table: "process_metrics",
                columns: new[] { "id", "timestamp" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_system_metrics",
                table: "system_metrics");

            migrationBuilder.DropPrimaryKey(
                name: "PK_process_metrics",
                table: "process_metrics");

            migrationBuilder.AlterColumn<long>(
                name: "id",
                table: "system_metrics",
                type: "bigint",
                nullable: false,
                oldClrType: typeof(long),
                oldType: "bigint")
                .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn);

            migrationBuilder.AlterColumn<long>(
                name: "id",
                table: "process_metrics",
                type: "bigint",
                nullable: false,
                oldClrType: typeof(long),
                oldType: "bigint")
                .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn);

            migrationBuilder.AddPrimaryKey(
                name: "PK_system_metrics",
                table: "system_metrics",
                column: "id");

            migrationBuilder.AddPrimaryKey(
                name: "PK_process_metrics",
                table: "process_metrics",
                column: "id");
        }
    }
}
